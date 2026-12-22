import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Case, Prisma, CaseEventKind, CaseStatus, ClosureReason, Role } from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ExpertsService } from '../experts/experts.service';
import { UploadsService } from '../uploads/uploads.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { NotificationsService } from '../notifications/notifications.service';
import { bi } from '../../common/i18n';
import { isUniqueViolation, MAX_NUMBER_ATTEMPTS, numberPrefix, withSequence } from '../../common/readable-number';
import { CreateCaseDto } from './dto/create-case.dto';
import { UpdateCaseDto } from './dto/update-case.dto';
import { AssignCaseDto } from './dto/assign-case.dto';
import { RequestFollowUpDto, RespondFollowUpDto } from './dto/follow-up.dto';
import { PracticeDoneDto } from './dto/practice-done.dto';
import { AnswerCaseDto } from './dto/answer-case.dto';
import { ConfirmPriorityDto } from './dto/confirm-priority.dto';

// The Case Lifecycle state machine — 000-Project-Charter.md's Case Lifecycle
// (v0.3.0), ten states, every transition guarded here rather than trusted to
// callers. This is the one file where getting the Charter's own diagram
// wrong would be a real, farmer-facing bug, not just a modeling nicety.
@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly experts: ExpertsService,
    private readonly uploads: UploadsService,
    private readonly knowledge: KnowledgeService,
    private readonly notifications: NotificationsService,
  ) {}

  // The conversation on a case, kept in order. Best effort: the history is a record of what
  // happened, never a reason for the step itself to fail.
  private async recordEvent(caseId: string, kind: CaseEventKind, actorId: string | null, text?: string | null): Promise<void> {
    try {
      await this.prisma.caseEvent.create({ data: { caseId, kind, actorId, text: text ?? null } });
    } catch {
      // ignored on purpose
    }
  }

  // Everything said on the case, oldest first, with who said it. Same audience as the case itself.
  async history(caseId: string, requester: { userId: string; role: Role }) {
    const current = await this.getById(caseId, requester); // access check
    // A follow-up case continues the story of the case before it: walk back (a few steps) so the
    // reader sees the whole record, oldest first, each part labelled with its case number.
    const chain: { id: string; caseNumber: string | null }[] = [{ id: current.id, caseNumber: current.caseNumber }];
    let cursor = current.relatedCaseId;
    while (cursor && chain.length < 5) {
      const earlier = await this.prisma.case.findUnique({ where: { id: cursor }, select: { id: true, caseNumber: true, relatedCaseId: true, farmerId: true } });
      if (!earlier || earlier.farmerId !== current.farmerId) break;
      chain.unshift({ id: earlier.id, caseNumber: earlier.caseNumber });
      cursor = earlier.relatedCaseId;
    }
    const numberOf = new Map(chain.map((c) => [c.id, c.caseNumber]));
    const events = await this.prisma.caseEvent.findMany({ where: { caseId: { in: chain.map((c) => c.id) } }, orderBy: { createdAt: 'asc' } });
    const ids = [...new Set(events.map((e) => e.actorId).filter((x): x is string => !!x))];
    const actors = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true } }) : [];
    const byId = new Map(actors.map((a) => [a.id, a]));
    return events.map((e) => ({
      id: e.id,
      caseId: e.caseId,
      caseNumber: numberOf.get(e.caseId) ?? null,
      kind: e.kind,
      text: e.text,
      mediaUrl: e.mediaUrl,
      createdAt: e.createdAt,
      actorName: e.actorId ? byId.get(e.actorId)?.name ?? null : null,
      actorRole: e.actorId ? byId.get(e.actorId)?.role ?? null : null,
    }));
  }

  async createDraft(farmerId: string, dto: CreateCaseDto): Promise<Case> {
    await this.assertFarmLandOwnership(dto.farmLandId, farmerId);
    if (dto.relatedCaseId) {
      const earlier = await this.prisma.case.findUnique({ where: { id: dto.relatedCaseId }, select: { farmerId: true } });
      if (!earlier || earlier.farmerId !== farmerId) {
        throw new BadRequestException(bi('Choose one of your own earlier cases', 'మీ స్వంత ముందటి కేసును ఎంచుకోండి'));
      }
    }
    const created = await this.prisma.case.create({
      data: {
        farmerId,
        farmLandId: dto.farmLandId,
        categoryId: dto.categoryId,
        cropId: dto.cropId,
        cropName: dto.cropId ? null : dto.cropName?.trim() || null,
        relatedCaseId: dto.relatedCaseId ?? null,
        problemDescription: dto.problemDescription,
        evidenceNotes: dto.evidenceNotes,
        priorityRequested: dto.requestPriority ?? false,
        status: CaseStatus.DRAFT,
      },
    });
    await this.audit.log({
      actorId: farmerId,
      action: 'case.draft.create',
      entityType: 'Case',
      entityId: created.id,
    });
    return created;
  }

  async updateDraft(caseId: string, farmerId: string, dto: UpdateCaseDto): Promise<Case> {
    const existing = await this.getOwnedByFarmer(caseId, farmerId);
    this.assertStatus(existing, [CaseStatus.DRAFT], 'edit');
    if (dto.farmLandId) {
      await this.assertFarmLandOwnership(dto.farmLandId, farmerId);
    }
    if (dto.relatedCaseId) {
      const earlier = await this.prisma.case.findUnique({ where: { id: dto.relatedCaseId }, select: { farmerId: true } });
      if (!earlier || earlier.farmerId !== farmerId || dto.relatedCaseId === caseId) {
        throw new BadRequestException(bi('Choose one of your own earlier cases', 'మీ స్వంత ముందటి కేసును ఎంచుకోండి'));
      }
    }
    const data: Prisma.CaseUncheckedUpdateInput = { ...dto };
    // a listed crop wins over a typed one, and typed names are trimmed — as when the case was created
    if (dto.cropId) data.cropName = null;
    else if (dto.cropName !== undefined) data.cropName = dto.cropName.trim() || null;
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data,
      include: { category: true, farmLand: true, crop: true },
    });
    await this.audit.log({
      actorId: farmerId,
      action: 'case.draft.update',
      entityType: 'Case',
      entityId: caseId,
    });
    return updated;
  }

  // Farmer: attaches a photo/video to any case they haven't closed yet —
  // not DRAFT-only like updateDraft, since a farmer may want to add
  // evidence after an expert asks for it mid-conversation, well past the
  // point the case was submitted.
  async addEvidenceMedia(caseId: string, farmerId: string, file: Express.Multer.File): Promise<Case> {
    const existing = await this.getOwnedByFarmer(caseId, farmerId);
    if (existing.status === CaseStatus.CLOSED) {
      throw new BadRequestException(bi('Cannot add evidence to a closed case', 'మూసివేసిన కేసుకు ఆధారాలు జోడించలేరు'));
    }
    const url = await this.uploads.uploadCaseEvidence(caseId, file);
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { evidenceMediaUrls: { push: url } },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.audit.log({
      actorId: farmerId,
      action: 'case.evidence.upload',
      entityType: 'Case',
      entityId: caseId,
    });
    return updated;
  }

  // The farmer takes one of their own photos/videos off the case (testers: "unable to delete").
  // Only the listing is changed; the audit log keeps the address so a removal can be traced.
  async removeEvidenceMedia(caseId: string, farmerId: string, url: string): Promise<Case> {
    const existing = await this.getOwnedByFarmer(caseId, farmerId);
    if (existing.status === CaseStatus.CLOSED) {
      throw new BadRequestException(bi('Cannot remove evidence from a closed case', 'మూసివేసిన కేసు నుండి ఆధారాలను తొలగించలేరు'));
    }
    if (!existing.evidenceMediaUrls.includes(url)) {
      throw new NotFoundException(bi('That photo or video is not on this case', 'ఆ ఫోటో లేదా వీడియో ఈ కేసులో లేదు'));
    }
    // One statement, so an upload that lands at the same moment is never overwritten, and a case
    // that was closed since the read above is still refused.
    const changed = await this.prisma.$executeRaw`UPDATE "Case" SET "evidenceMediaUrls" = array_remove("evidenceMediaUrls", ${url}) WHERE "id" = ${caseId} AND "status" <> 'CLOSED'::"CaseStatus"`;
    if (changed === 0) {
      throw new BadRequestException(bi('Cannot remove evidence from a closed case', 'మూసివేసిన కేసు నుండి ఆధారాలను తొలగించలేరు'));
    }
    await this.audit.log({
      actorId: farmerId,
      action: 'case.evidence.remove',
      entityType: 'Case',
      entityId: caseId,
      metadata: { url },
    });
    // an expert already working on it should not find evidence missing without being told
    if (existing.assignedExpertId) {
      await this.notifications.create(
        existing.assignedExpertId,
        'case.evidence.removed',
        bi('A photo or video was removed from a case', 'ఒక కేసు నుండి ఫోటో లేదా వీడియో తొలగించబడింది'),
        bi(`${existing.caseNumber ?? 'A case'}: the farmer removed an attachment`, `${existing.caseNumber ?? 'ఒక కేసు'}: రైతు ఒక జోడింపును తొలగించారు`),
        `/expert/cases/${caseId}`,
      );
    }
    return this.prisma.case.findUniqueOrThrow({
      where: { id: caseId },
      include: {
        category: true,
        farmLand: true,
        crop: true,
        relatedCase: { select: { id: true, caseNumber: true } },
        knowledgeArticle: { select: { id: true, title: true, status: true } },
      },
    });
  }

  // New cases start as "Unknown Problem" (the farmer is no longer asked); the moderator, or the
  // expert the case is assigned to, sets the real category here.
  async setCategory(caseId: string, actor: { userId: string; role: Role }, categoryId: string): Promise<Case> {
    const existing = await this.getOrThrow(caseId);
    if (actor.role === Role.EXPERT && existing.assignedExpertId !== actor.userId) {
      throw new ForbiddenException(bi('This case is not assigned to you', 'ఈ కేసు మీకు కేటాయించబడలేదు'));
    }
    if (existing.status === CaseStatus.CLOSED || existing.status === CaseStatus.DRAFT) {
      throw new BadRequestException(bi('The category can only be changed on a case that is open and sent', 'తెరిచి ఉన్న, పంపిన కేసు వర్గాన్ని మాత్రమే మార్చవచ్చు'));
    }
    const category = await this.prisma.caseCategoryMaster.findUnique({ where: { id: categoryId } });
    if (!category) throw new NotFoundException(bi('Category not found', 'వర్గం కనుగొనబడలేదు'));
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { categoryId },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.audit.log({
      actorId: actor.userId,
      action: 'case.category.change',
      entityType: 'Case',
      entityId: caseId,
      metadata: { from: existing.categoryId, to: categoryId },
    });
    return updated;
  }

  async submit(caseId: string, farmerId: string): Promise<Case> {
    const existing = await this.getOwnedByFarmer(caseId, farmerId);
    this.assertStatus(existing, [CaseStatus.DRAFT], 'submit');

    const updated = await this.submitWithNumber(caseId, farmerId);
    await this.recordEvent(caseId, CaseEventKind.SUBMITTED, farmerId, existing.problemDescription);
    await this.audit.log({
      actorId: farmerId,
      action: 'case.submit',
      entityType: 'Case',
      entityId: caseId,
      metadata: { caseNumber: updated.caseNumber },
    });
    await this.notifications.notifyRole(
      Role.MODERATOR,
      'case.submitted',
      bi('New case submitted', 'కొత్త కేసు సమర్పించబడింది'),
      bi(`${updated.caseNumber} is waiting for review`, `${updated.caseNumber} సమీక్ష కోసం వేచి ఉంది`),
      '/moderator/queue',
    );
    return updated;
  }

  // Moderator: SUBMITTED -> UNDER_REVIEW. The Charter's own triage/completeness
  // check (Section 9.1) — separate from Assigned, which is a distinct action.
  async startReview(caseId: string, moderatorId: string): Promise<Case> {
    const existing = await this.getOrThrow(caseId);
    this.assertStatus(existing, [CaseStatus.SUBMITTED], 'move to review');
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.UNDER_REVIEW },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.audit.log({
      actorId: moderatorId,
      action: 'case.review.start',
      entityType: 'Case',
      entityId: caseId,
    });
    return updated;
  }

  // Moderator: UNDER_REVIEW -> ASSIGNED. Requires the expert's credentials to
  // actually be VERIFIED (Charter v0.4.0 / Risk R9) — this is the real
  // enforcement point, not just a UI affordance.
  async assign(caseId: string, moderatorId: string, dto: AssignCaseDto): Promise<Case> {
    const existing = await this.getOrThrow(caseId);
    this.assertStatus(existing, [CaseStatus.UNDER_REVIEW], 'assign');

    const expertVerified = await this.experts.isVerified(dto.expertId);
    if (!expertVerified) {
      throw new BadRequestException(
        bi('Cannot assign a case to an expert whose credentials are not verified', 'ధృవీకరించని నిపుణుడికి కేసును కేటాయించలేరు'),
      );
    }

    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.ASSIGNED, assignedExpertId: dto.expertId },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.recordEvent(caseId, CaseEventKind.ASSIGNED, moderatorId);
    await this.audit.log({
      actorId: moderatorId,
      action: 'case.assign',
      entityType: 'Case',
      entityId: caseId,
      metadata: { expertId: dto.expertId },
    });
    await this.notifications.create(
      dto.expertId,
      'case.assigned',
      bi('New case assigned to you', 'మీకు కొత్త కేసు కేటాయించబడింది'),
      bi(`${updated.caseNumber ?? 'A case'} needs your review`, `${updated.caseNumber ?? 'ఒక కేసు'}కు మీ సమీక్ష అవసరం`),
      `/expert/cases/${caseId}`,
    );
    return updated;
  }

  // Expert: ASSIGNED -> EXPERT_WORKING.
  async startWork(caseId: string, expertId: string): Promise<Case> {
    const existing = await this.getOwnedByExpert(caseId, expertId);
    this.assertStatus(existing, [CaseStatus.ASSIGNED], 'start work on');
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.EXPERT_WORKING },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.audit.log({
      actorId: expertId,
      action: 'case.work.start',
      entityType: 'Case',
      entityId: caseId,
    });
    return updated;
  }

  // Expert: EXPERT_WORKING -> WAITING_FARMER.
  async requestFollowUp(caseId: string, expertId: string, dto: RequestFollowUpDto): Promise<Case> {
    const existing = await this.getOwnedByExpert(caseId, expertId);
    this.assertStatus(existing, [CaseStatus.EXPERT_WORKING], 'request follow-up on');
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.WAITING_FARMER, followUpQuestion: dto.question, followUpResponse: null },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.recordEvent(caseId, CaseEventKind.FOLLOW_UP_ASKED, expertId, dto.question);
    await this.audit.log({
      actorId: expertId,
      action: 'case.followup.request',
      entityType: 'Case',
      entityId: caseId,
    });
    await this.notifications.create(
      existing.farmerId,
      'case.followup.requested',
      bi('The expert has a question for you', 'నిపుణుడికి మీ కోసం ఒక ప్రశ్న ఉంది'),
      bi(`${updated.caseNumber ?? 'Your case'}: ${dto.question}`, `${updated.caseNumber ?? 'మీ కేసు'}: ${dto.question}`),
      `/cases/${caseId}`,
    );
    return updated;
  }

  // Farmer: WAITING_FARMER -> EXPERT_WORKING (loops back per the Charter's
  // Case Lifecycle diagram — this is not a new state, it's a return trip).
  async respondFollowUp(caseId: string, farmerId: string, dto: RespondFollowUpDto): Promise<Case> {
    const existing = await this.getOwnedByFarmer(caseId, farmerId);
    this.assertStatus(existing, [CaseStatus.WAITING_FARMER], 'respond to');
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.EXPERT_WORKING, followUpResponse: dto.answer },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.recordEvent(caseId, CaseEventKind.FOLLOW_UP_ANSWERED, farmerId, dto.answer);
    await this.audit.log({
      actorId: farmerId,
      action: 'case.followup.respond',
      entityType: 'Case',
      entityId: caseId,
    });
    if (updated.assignedExpertId) {
      await this.notifications.create(
        updated.assignedExpertId,
        'case.followup.answered',
        bi('The farmer responded to your question', 'రైతు మీ ప్రశ్నకు స్పందించారు'),
        bi(`${updated.caseNumber ?? 'A case'} is ready to continue`, `${updated.caseNumber ?? 'ఒక కేసు'} కొనసాగించడానికి సిద్ధంగా ఉంది`),
        `/expert/cases/${caseId}`,
      );
    }
    return updated;
  }

  // Farmer: "I did what you advised", with a few words (the new photos are added through the
  // evidence upload just before). The case stays ANSWERED; the entry goes on the case history and
  // the expert is told.
  async practiceDone(caseId: string, farmerId: string, dto: PracticeDoneDto): Promise<Case> {
    const existing = await this.getOwnedByFarmer(caseId, farmerId);
    this.assertStatus(existing, [CaseStatus.ANSWERED], 'record the practice on');
    const photos = dto.photos ?? 0;
    const text = photos > 0 ? `${dto.note.trim()}\n(+${photos} photo${photos > 1 ? 's' : ''} / ఫోటోలు)` : dto.note.trim();
    await this.recordEvent(caseId, CaseEventKind.PRACTICE_DONE, farmerId, text);
    await this.audit.log({
      actorId: farmerId,
      action: 'case.practice.done',
      entityType: 'Case',
      entityId: caseId,
    });
    if (existing.assignedExpertId) {
      await this.notifications.create(
        existing.assignedExpertId,
        'case.practice.done',
        bi('The farmer has followed your advice', 'రైతు మీ సలహాను పాటించారు'),
        bi(`${existing.caseNumber ?? 'A case'} has a practice update`, `${existing.caseNumber ?? 'ఒక కేసు'}కు ఆచరణ నవీకరణ ఉంది`),
        `/expert/cases/${caseId}`,
      );
    }
    return existing;
  }

  // Expert: EXPERT_WORKING -> ANSWERED.
  async answer(caseId: string, expertId: string, dto: AnswerCaseDto): Promise<Case> {
    const existing = await this.getOwnedByExpert(caseId, expertId);
    this.assertStatus(existing, [CaseStatus.EXPERT_WORKING], 'answer');
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.ANSWERED, resolutionNotes: dto.resolutionNotes },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.recordEvent(caseId, CaseEventKind.ANSWERED, expertId, dto.resolutionNotes);
    await this.audit.log({
      actorId: expertId,
      action: 'case.answer',
      entityType: 'Case',
      entityId: caseId,
    });
    await this.notifications.create(
      existing.farmerId,
      'case.answered',
      bi('Your case has been answered', 'మీ కేసుకు సమాధానం వచ్చింది'),
      bi(`${updated.caseNumber ?? 'Your case'} has advice from the expert`, `${updated.caseNumber ?? 'మీ కేసు'}కు నిపుణుడి నుండి సలహా వచ్చింది`),
      `/cases/${caseId}`,
    );
    return updated;
  }

  // Expert: a recorded voice message for the farmer, kept on the case history (testers 15/12: "send
  // a voice message like WhatsApp instead of converting it to text"). The expert still answers the
  // case with the Answer button; the farmer hears the recording in the case history.
  // A voice message is either extra advice (the case stays with the expert) or, with asQuestion,
  // a spoken follow-up question: the case then waits for the farmer exactly as a typed one does.
  async addExpertVoice(caseId: string, expertId: string, file: Express.Multer.File, asQuestion = false): Promise<{ mediaUrl: string }> {
    const existing = await this.getOwnedByExpert(caseId, expertId);
    this.assertStatus(existing, [CaseStatus.EXPERT_WORKING], 'send a voice message on');
    const mediaUrl = await this.uploads.uploadCaseVoice(caseId, file);
    await this.prisma.caseEvent.create({
      data: { caseId, kind: CaseEventKind.EXPERT_VOICE, actorId: expertId, text: null, mediaUrl },
    });
    if (asQuestion) {
      const question = bi(
        'Voice question: please listen to the latest voice message in the case history, then reply.',
        'వాయిస్ ప్రశ్న: కేసు చరిత్రలోని తాజా వాయిస్ సందేశాన్ని విని, సమాధానం ఇవ్వండి.',
      );
      await this.prisma.case.update({
        where: { id: caseId },
        data: { status: CaseStatus.WAITING_FARMER, followUpQuestion: question, followUpResponse: null },
      });
      await this.recordEvent(caseId, CaseEventKind.FOLLOW_UP_ASKED, expertId, question);
    }
    await this.audit.log({ actorId: expertId, action: 'case.voice', entityType: 'Case', entityId: caseId });
    await this.notifications.create(
      existing.farmerId,
      asQuestion ? 'case.followup.requested' : 'case.voice',
      asQuestion
        ? bi('The expert has a question for you', 'నిపుణుడికి మీ కోసం ఒక ప్రశ్న ఉంది')
        : bi('The expert sent you a voice message', 'నిపుణుడు మీకు వాయిస్ సందేశం పంపారు'),
      bi(`${existing.caseNumber ?? 'Your case'}: tap to listen`, `${existing.caseNumber ?? 'మీ కేసు'}: వినడానికి నొక్కండి`),
      `/cases/${caseId}`,
    );
    return { mediaUrl };
  }

  // Farmer: ANSWERED -> FARMER_CONFIRMED -> CLOSED (Resolved). Charter models
  // Farmer Confirmed as a real state, but nothing else happens there — it
  // closes in the same transaction rather than waiting on a second action
  // nobody would ever take separately.
  async confirm(caseId: string, farmerId: string): Promise<Case> {
    const existing = await this.getOwnedByFarmer(caseId, farmerId);
    this.assertStatus(existing, [CaseStatus.ANSWERED], 'confirm');
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: {
        status: CaseStatus.CLOSED,
        closureReason: ClosureReason.RESOLVED,
        closedAt: new Date(),
      },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.recordEvent(caseId, CaseEventKind.CONFIRMED, farmerId);
    await this.audit.log({
      actorId: farmerId,
      action: 'case.confirm',
      entityType: 'Case',
      entityId: caseId,
    });
    // Closing a case as Resolved is what triggers the Knowledge Article
    // Publication Workflow (Charter Section 9.1) — Abandoned closures don't,
    // since there's no expert solution to turn into an article.
    await this.knowledge.createDraftFromCase(updated);
    if (updated.assignedExpertId) {
      await this.notifications.create(
        updated.assignedExpertId,
        'case.confirmed',
        bi('Farmer confirmed your solution', 'రైతు మీ పరిష్కారాన్ని ధృవీకరించారు'),
        bi(`${updated.caseNumber ?? 'A case'} is closed as resolved`, `${updated.caseNumber ?? 'ఒక కేసు'} పరిష్కరించబడి మూసివేయబడింది`),
        `/expert/cases/${caseId}`,
      );
    }
    // Farmer Confirmed is real but transient — CLOSED is what the record
    // shows, exactly matching the Charter's own diagram (Answered -> Farmer
    // Confirmed -> Closed happen as one farmer action).
    return updated;
  }

  // Farmer: ANSWERED -> REOPENED -> EXPERT_WORKING (a dispute, not a new
  // Case — per Charter's Case glossary entry, a post-closure recurrence
  // becomes a *new*, linked Case; this path is only for disputing an answer
  // before ever confirming it).
  async dispute(caseId: string, farmerId: string): Promise<Case> {
    const existing = await this.getOwnedByFarmer(caseId, farmerId);
    this.assertStatus(existing, [CaseStatus.ANSWERED], 'dispute');
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.EXPERT_WORKING },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.recordEvent(caseId, CaseEventKind.DISPUTED, farmerId);
    await this.audit.log({
      actorId: farmerId,
      action: 'case.dispute',
      entityType: 'Case',
      entityId: caseId,
      metadata: { transientState: 'REOPENED' },
    });
    if (updated.assignedExpertId) {
      await this.notifications.create(
        updated.assignedExpertId,
        'case.disputed',
        bi('Farmer disputed your answer', 'రైతు మీ సమాధానాన్ని వివాదాస్పదం చేశారు'),
        bi(`${updated.caseNumber ?? 'A case'} needs another look`, `${updated.caseNumber ?? 'ఒక కేసు'}ను మళ్ళీ చూడాలి`),
        `/expert/cases/${caseId}`,
      );
    }
    return updated;
  }

  // Administrator: WAITING_FARMER -> CLOSED (Abandoned), after the SLA
  // window. actorId is optional because CasesSchedulerService also calls
  // this for cases past the SLA automatically (see cases.scheduler.ts) —
  // there's no human actor for those, so the audit entry just omits one
  // rather than attributing the system's own action to whichever
  // Administrator happens to exist.
  async abandon(caseId: string, actorId?: string): Promise<Case> {
    const existing = await this.getOrThrow(caseId);
    this.assertStatus(existing, [CaseStatus.WAITING_FARMER], 'abandon');
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.CLOSED, closureReason: ClosureReason.ABANDONED, closedAt: new Date() },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.audit.log({
      actorId,
      action: 'case.abandon',
      entityType: 'Case',
      entityId: caseId,
      metadata: actorId ? undefined : { trigger: 'scheduler' },
    });
    await this.notifications.create(
      updated.farmerId,
      'case.abandoned',
      bi('Your case was closed — no response received', 'మీ కేసు మూసివేయబడింది — స్పందన అందలేదు'),
      bi(
        `${updated.caseNumber ?? 'Your case'} was closed after waiting too long for your response`,
        `${updated.caseNumber ?? 'మీ కేసు'} మీ స్పందన కోసం చాలా కాలం వేచిన తర్వాత మూసివేయబడింది`,
      ),
      `/cases/${caseId}`,
    );
    return updated;
  }

  // Moderator/Administrator: confirms or rejects a farmer's priority
  // request — the actual anti-abuse gate (Charter v0.3.0), separate from the
  // farmer's ask itself.
  async confirmPriority(caseId: string, actorId: string, dto: ConfirmPriorityDto): Promise<Case> {
    const existing = await this.getOrThrow(caseId);
    if (!existing.priorityRequested) {
      throw new BadRequestException(bi('This case did not request priority handling', 'ఈ కేసు ప్రాధాన్యతను అభ్యర్థించలేదు'));
    }
    const updated = await this.prisma.case.update({
      where: { id: caseId },
      data: {
        isPriority: dto.approve,
        priorityConfirmedBy: actorId,
      },
      include: { category: true, farmLand: true, crop: true },
    });
    await this.audit.log({
      actorId,
      action: dto.approve ? 'case.priority.approve' : 'case.priority.reject',
      entityType: 'Case',
      entityId: caseId,
    });
    await this.notifications.create(
      updated.farmerId,
      dto.approve ? 'case.priority.approved' : 'case.priority.rejected',
      dto.approve
        ? bi('Priority handling approved', 'ప్రాధాన్యత నిర్వహణ ఆమోదించబడింది')
        : bi('Priority request declined', 'ప్రాధాన్యత అభ్యర్థన తిరస్కరించబడింది'),
      bi(`${updated.caseNumber ?? 'Your case'}`, `${updated.caseNumber ?? 'మీ కేసు'}`),
      `/cases/${caseId}`,
    );
    return updated;
  }

  // CasesSchedulerService's sweep target: cases that have been sitting in
  // Waiting Farmer since before the SLA cutoff. updatedAt is the right
  // field here, not followUp timestamps — every transition into
  // WAITING_FARMER (requestFollowUp) bumps it, so it always reflects when
  // the farmer's clock actually started.
  async findStaleWaitingFarmer(olderThan: Date) {
    return this.prisma.case.findMany({
      where: { status: CaseStatus.WAITING_FARMER, updatedAt: { lt: olderThan } },
      select: { id: true },
    });
  }

  async listMine(farmerId: string) {
    return this.prisma.case.findMany({
      where: { farmerId },
      orderBy: [{ isPriority: 'desc' }, { updatedAt: 'desc' }],
      include: { category: true, farmLand: true, crop: true },
    });
  }

  async listAssigned(expertId: string) {
    return this.prisma.case.findMany({
      where: { assignedExpertId: expertId, status: { notIn: [CaseStatus.CLOSED] } },
      orderBy: [{ isPriority: 'desc' }, { submittedAt: 'asc' }],
      include: { category: true, farmLand: true, crop: true, farmer: { select: { name: true, mobileNumber: true, userCode: true } } },
    });
  }

  // Moderator triage queue: everything awaiting review or assignment.
  async listQueue() {
    return this.prisma.case.findMany({
      where: { status: { in: [CaseStatus.SUBMITTED, CaseStatus.UNDER_REVIEW] } },
      orderBy: [{ isPriority: 'desc' }, { submittedAt: 'asc' }],
      include: { category: true, farmLand: true, crop: true, farmer: { select: { name: true, mobileNumber: true, userCode: true } } },
    });
  }

  async getById(caseId: string, requester: { userId: string; role: Role }) {
    const found = await this.prisma.case.findUnique({
      where: { id: caseId },
      include: {
        category: true,
        farmLand: true,
        crop: true,
        relatedCase: { select: { id: true, caseNumber: true } },
        knowledgeArticle: { select: { id: true, title: true, status: true } },
      },
    });
    if (!found) throw new NotFoundException(bi('Case not found', 'కేసు కనుగొనబడలేదు'));

    const isOwnerFarmer = found.farmerId === requester.userId;
    const isAssignedExpert = found.assignedExpertId === requester.userId;
    const isStaff = requester.role === Role.MODERATOR || requester.role === Role.ADMINISTRATOR;
    if (!isOwnerFarmer && !isAssignedExpert && !isStaff) {
      throw new ForbiddenException(bi('You do not have access to this case', 'మీకు ఈ కేసుకు ప్రాప్యత లేదు'));
    }
    // The expert working the case (and staff) can see who the farmer is and ring them (testers,
    // 15/12). The farmer already knows their own details, so they are not sent back to them.
    if (isOwnerFarmer) return found;
    const farmer = await this.prisma.user.findUnique({
      where: { id: found.farmerId },
      select: { name: true, mobileNumber: true, userCode: true },
    });
    return { ...found, farmerContact: farmer ?? null };
  }

  private async getOrThrow(caseId: string): Promise<Case> {
    const found = await this.prisma.case.findUnique({ where: { id: caseId } });
    if (!found) throw new NotFoundException(bi('Case not found', 'కేసు కనుగొనబడలేదు'));
    return found;
  }

  private async getOwnedByFarmer(caseId: string, farmerId: string): Promise<Case> {
    const found = await this.getOrThrow(caseId);
    if (found.farmerId !== farmerId) {
      throw new ForbiddenException(bi('This case does not belong to you', 'ఈ కేసు మీది కాదు'));
    }
    return found;
  }

  private async getOwnedByExpert(caseId: string, expertId: string): Promise<Case> {
    const found = await this.getOrThrow(caseId);
    if (found.assignedExpertId !== expertId) {
      throw new ForbiddenException(bi('This case is not assigned to you', 'ఈ కేసు మీకు కేటాయించబడలేదు'));
    }
    return found;
  }

  private async assertFarmLandOwnership(farmLandId: string, farmerId: string): Promise<void> {
    const farmLand = await this.prisma.farmLand.findUnique({ where: { id: farmLandId } });
    if (!farmLand || farmLand.farmerId !== farmerId || farmLand.archivedAt) {
      throw new ForbiddenException(bi('This Farm/Land parcel does not belong to you', 'ఈ పొలం స్థలం మీది కాదు'));
    }
  }

  private assertStatus(existing: Case, allowed: CaseStatus[], actionEn: string): void {
    if (!allowed.includes(existing.status)) {
      throw new BadRequestException(
        bi(
          `Cannot ${actionEn} a case in ${existing.status} status`,
          `${existing.status} స్థితిలో ఉన్న కేసును ${actionEn} చేయలేరు`,
        ),
      );
    }
  }

  // CASE-HHC0003-20261024-001: the member, the day, and which case of theirs that day. Counted
  // per member per day; the unique constraint backs it up and a race just takes the next number.
  private async submitWithNumber(caseId: string, farmerId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: farmerId }, select: { userCode: true } });
    const prefix = numberPrefix('CASE', user?.userCode);
    for (let attempt = 0; attempt < MAX_NUMBER_ATTEMPTS; attempt++) {
      const so_far = await this.prisma.case.count({ where: { farmerId, caseNumber: { startsWith: prefix } } });
      try {
        return await this.prisma.case.update({
          where: { id: caseId },
          data: { status: CaseStatus.SUBMITTED, caseNumber: withSequence(prefix, so_far + 1 + attempt), submittedAt: new Date() },
          include: { category: true, farmLand: true, crop: true },
        });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    // Practically unreachable; fall back to a random suffix rather than fail the farmer's submit.
    return this.prisma.case.update({
      where: { id: caseId },
      data: { status: CaseStatus.SUBMITTED, caseNumber: `${prefix}${crypto.randomBytes(3).toString('hex').toUpperCase()}`, submittedAt: new Date() },
      include: { category: true, farmLand: true, crop: true },
    });
  }
}
