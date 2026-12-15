import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Case, CaseStatus, ClosureReason, Role } from '@prisma/client';
import { CasesService } from './cases.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ExpertsService } from '../experts/experts.service';
import { UploadsService } from '../uploads/uploads.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { NotificationsService } from '../notifications/notifications.service';

// The guarded state machine behind 000-Project-Charter.md's ten-state Case
// Lifecycle — only ever exercised manually via curl until now. This suite
// covers every guard (status transitions, ownership checks, the
// expert-verification gate on assign, the priority-confirmation gate) so a
// future change to this file can't silently break the lifecycle.

function buildCase(overrides: Partial<Case> = {}): Case {
  return {
    id: 'case-1',
    caseNumber: null,
    farmerId: 'farmer-1',
    farmLandId: 'farmland-1',
    categoryId: 'category-1',
    cropId: null,
    cropName: null,
    relatedCaseId: null,
    problemDescription: 'Leaves have yellow spots.',
    evidenceNotes: null,
    evidenceMediaUrls: [],
    status: CaseStatus.DRAFT,
    closureReason: null,
    assignedExpertId: null,
    priorityRequested: false,
    isPriority: false,
    priorityConfirmedBy: null,
    followUpQuestion: null,
    followUpResponse: null,
    resolutionNotes: null,
    submittedAt: null,
    closedAt: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  };
}

describe('CasesService', () => {
  let prisma: {
    case: { create: jest.Mock; update: jest.Mock; findUnique: jest.Mock; findUniqueOrThrow: jest.Mock; findMany: jest.Mock; count: jest.Mock };
    $executeRaw: jest.Mock;
    caseCategoryMaster: { findUnique: jest.Mock };
    farmLand: { findUnique: jest.Mock };
    user: { findUnique: jest.Mock };
  };
  let audit: { log: jest.Mock };
  let experts: { isVerified: jest.Mock };
  let uploads: { uploadCaseEvidence: jest.Mock };
  let knowledge: { createDraftFromCase: jest.Mock };
  let notifications: { create: jest.Mock; notifyRole: jest.Mock };
  let service: CasesService;

  beforeEach(() => {
    prisma = {
      case: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), findMany: jest.fn(), count: jest.fn().mockResolvedValue(0) },
      $executeRaw: jest.fn(),
      caseCategoryMaster: { findUnique: jest.fn() },
      user: { findUnique: jest.fn().mockResolvedValue({ userCode: 'HHC-0003' }) },
      farmLand: { findUnique: jest.fn() },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    experts = { isVerified: jest.fn() };
    uploads = { uploadCaseEvidence: jest.fn() };
    knowledge = { createDraftFromCase: jest.fn().mockResolvedValue(null) };
    notifications = { create: jest.fn().mockResolvedValue(undefined), notifyRole: jest.fn().mockResolvedValue(undefined) };
    service = new CasesService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
      experts as unknown as ExpertsService,
      uploads as unknown as UploadsService,
      knowledge as unknown as KnowledgeService,
      notifications as unknown as NotificationsService,
    );
  });

  describe('createDraft', () => {
    it('creates a DRAFT case when the farmer owns the Farm/Land parcel', async () => {
      prisma.farmLand.findUnique.mockResolvedValue({ id: 'farmland-1', farmerId: 'farmer-1' });
      prisma.case.create.mockResolvedValue(buildCase());

      await service.createDraft('farmer-1', {
        farmLandId: 'farmland-1',
        categoryId: 'category-1',
        problemDescription: 'Leaves have yellow spots.',
      });

      expect(prisma.case.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: CaseStatus.DRAFT, farmerId: 'farmer-1' }) }),
      );
    });

    it('rejects a Farm/Land parcel the farmer does not own', async () => {
      prisma.farmLand.findUnique.mockResolvedValue({ id: 'farmland-1', farmerId: 'someone-else' });

      await expect(
        service.createDraft('farmer-1', {
          farmLandId: 'farmland-1',
          categoryId: 'category-1',
          problemDescription: 'Leaves have yellow spots.',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.case.create).not.toHaveBeenCalled();
    });
  });

  describe('addEvidenceMedia', () => {
    const fakeFile = { originalname: 'leaf.jpg', mimetype: 'image/jpeg', size: 1024 } as Express.Multer.File;

    it('uploads and appends the resulting URL to evidenceMediaUrls', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.SUBMITTED }));
      uploads.uploadCaseEvidence.mockResolvedValue('https://example.supabase.co/storage/v1/object/public/case-evidence/leaf.jpg');
      prisma.case.update.mockResolvedValue(
        buildCase({ evidenceMediaUrls: ['https://example.supabase.co/storage/v1/object/public/case-evidence/leaf.jpg'] }),
      );

      await service.addEvidenceMedia('case-1', 'farmer-1', fakeFile);

      expect(uploads.uploadCaseEvidence).toHaveBeenCalledWith('case-1', fakeFile);
      expect(prisma.case.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { evidenceMediaUrls: { push: 'https://example.supabase.co/storage/v1/object/public/case-evidence/leaf.jpg' } },
        }),
      );
    });

    it('refuses to add evidence to a CLOSED case', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.CLOSED }));
      await expect(service.addEvidenceMedia('case-1', 'farmer-1', fakeFile)).rejects.toThrow(BadRequestException);
      expect(uploads.uploadCaseEvidence).not.toHaveBeenCalled();
    });

    it('refuses a farmer who does not own the case', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ farmerId: 'someone-else' }));
      await expect(service.addEvidenceMedia('case-1', 'farmer-1', fakeFile)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('removeEvidenceMedia', () => {
    const a = 'https://example.supabase.co/storage/v1/object/public/case-evidence/a.jpg';
    const b = 'https://example.supabase.co/storage/v1/object/public/case-evidence/b.jpg';

    it('takes only the named photo off the case and logs it', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.SUBMITTED, evidenceMediaUrls: [a, b] }));
      prisma.$executeRaw.mockResolvedValue(1);
      prisma.case.findUniqueOrThrow.mockResolvedValue(buildCase({ evidenceMediaUrls: [b] }));
      const r = await service.removeEvidenceMedia('case-1', 'farmer-1', a);
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      expect(prisma.case.update).not.toHaveBeenCalled(); // never rewrites the whole list from a stale read
      expect(r.evidenceMediaUrls).toEqual([b]);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'case.evidence.remove', metadata: { url: a } }));
    });

    it('refuses an address that is not on the case', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ evidenceMediaUrls: [b] }));
      await expect(service.removeEvidenceMedia('case-1', 'farmer-1', a)).rejects.toThrow(NotFoundException);
      expect(prisma.case.update).not.toHaveBeenCalled();
    });

    it('refuses on a CLOSED case', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.CLOSED, evidenceMediaUrls: [a] }));
      await expect(service.removeEvidenceMedia('case-1', 'farmer-1', a)).rejects.toThrow(BadRequestException);
    });

    it('refuses when the case was closed between the read and the write', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.SUBMITTED, evidenceMediaUrls: [a] }));
      prisma.$executeRaw.mockResolvedValue(0);
      await expect(service.removeEvidenceMedia('case-1', 'farmer-1', a)).rejects.toThrow(BadRequestException);
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('refuses a farmer who does not own the case', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ farmerId: 'someone-else', evidenceMediaUrls: [a] }));
      await expect(service.removeEvidenceMedia('case-1', 'farmer-1', a)).rejects.toThrow(ForbiddenException);
    });

    it('tells the assigned expert when an attachment is removed from their case', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.EXPERT_WORKING, assignedExpertId: 'expert-1', caseNumber: 'C-1', evidenceMediaUrls: [a] }));
      prisma.$executeRaw.mockResolvedValue(1);
      prisma.case.findUniqueOrThrow.mockResolvedValue(buildCase({ evidenceMediaUrls: [] }));
      await service.removeEvidenceMedia('case-1', 'farmer-1', a);
      expect(notifications.create).toHaveBeenCalledWith('expert-1', 'case.evidence.removed', expect.any(String), expect.stringContaining('C-1'), '/expert/cases/case-1');
    });
  });

  describe('setCategory', () => {
    it('lets a moderator set the category on an open case and records it', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.UNDER_REVIEW, categoryId: 'unknown' }));
      prisma.caseCategoryMaster.findUnique.mockResolvedValue({ id: 'pest' });
      prisma.case.update.mockResolvedValue(buildCase({ categoryId: 'pest' }));
      await service.setCategory('case-1', { userId: 'mod-1', role: Role.MODERATOR }, 'pest');
      expect(prisma.case.update).toHaveBeenCalledWith(expect.objectContaining({ data: { categoryId: 'pest' } }));
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'case.category.change', metadata: { from: 'unknown', to: 'pest' } }));
    });

    it('lets only the assigned expert do it', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.EXPERT_WORKING, assignedExpertId: 'expert-1' }));
      await expect(service.setCategory('case-1', { userId: 'expert-2', role: Role.EXPERT }, 'pest')).rejects.toThrow(ForbiddenException);
      expect(prisma.case.update).not.toHaveBeenCalled();
    });

    it('refuses a closed or draft case and an unknown category', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.CLOSED }));
      await expect(service.setCategory('case-1', { userId: 'mod-1', role: Role.MODERATOR }, 'pest')).rejects.toThrow(BadRequestException);
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.SUBMITTED }));
      prisma.caseCategoryMaster.findUnique.mockResolvedValue(null);
      await expect(service.setCategory('case-1', { userId: 'mod-1', role: Role.MODERATOR }, 'nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('submit', () => {
    it('moves a DRAFT case to SUBMITTED and assigns a case number', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.DRAFT }));
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.submit('case-1', 'farmer-1');

      expect(result.status).toBe(CaseStatus.SUBMITTED);
      // the member's code, the day, and which case of theirs that day
      expect(result.caseNumber).toMatch(/^CASE-HHC0003-\d{8}-001$/);
    });

    it('numbers a member\'s second case of the day 002', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.DRAFT }));
      prisma.case.count.mockResolvedValue(1);
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));
      expect((await service.submit('case-1', 'farmer-1')).caseNumber).toMatch(/-002$/);
    });

    it('takes the next number if another submit from the same member took this one a moment earlier', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.DRAFT }));
      prisma.case.update
        .mockRejectedValueOnce(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }))
        .mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));
      expect((await service.submit('case-1', 'farmer-1')).caseNumber).toMatch(/-002$/);
    });

    it('refuses to submit a case that is not DRAFT', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.SUBMITTED }));

      await expect(service.submit('case-1', 'farmer-1')).rejects.toThrow(BadRequestException);
    });

    it('refuses to submit a case belonging to a different farmer', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.DRAFT, farmerId: 'someone-else' }));

      await expect(service.submit('case-1', 'farmer-1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('assign', () => {
    it('refuses to assign a case to an unverified expert', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.UNDER_REVIEW }));
      experts.isVerified.mockResolvedValue(false);

      await expect(service.assign('case-1', 'mod-1', { expertId: 'expert-1' })).rejects.toThrow(BadRequestException);
      expect(prisma.case.update).not.toHaveBeenCalled();
    });

    it('assigns a case to a verified expert', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.UNDER_REVIEW }));
      experts.isVerified.mockResolvedValue(true);
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.assign('case-1', 'mod-1', { expertId: 'expert-1' });

      expect(result.status).toBe(CaseStatus.ASSIGNED);
      expect(result.assignedExpertId).toBe('expert-1');
    });

    it('refuses to assign a case that is not UNDER_REVIEW', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.SUBMITTED }));
      experts.isVerified.mockResolvedValue(true);

      await expect(service.assign('case-1', 'mod-1', { expertId: 'expert-1' })).rejects.toThrow(BadRequestException);
    });
  });

  describe('startWork', () => {
    it('lets the assigned expert start work', async () => {
      prisma.case.findUnique.mockResolvedValue(
        buildCase({ status: CaseStatus.ASSIGNED, assignedExpertId: 'expert-1' }),
      );
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.startWork('case-1', 'expert-1');
      expect(result.status).toBe(CaseStatus.EXPERT_WORKING);
    });

    it('refuses a different expert', async () => {
      prisma.case.findUnique.mockResolvedValue(
        buildCase({ status: CaseStatus.ASSIGNED, assignedExpertId: 'expert-1' }),
      );

      await expect(service.startWork('case-1', 'expert-2')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('follow-up round trip', () => {
    it('requestFollowUp moves EXPERT_WORKING -> WAITING_FARMER and records the question', async () => {
      prisma.case.findUnique.mockResolvedValue(
        buildCase({ status: CaseStatus.EXPERT_WORKING, assignedExpertId: 'expert-1' }),
      );
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.requestFollowUp('case-1', 'expert-1', { question: 'Any pests visible?' });
      expect(result.status).toBe(CaseStatus.WAITING_FARMER);
      expect(result.followUpQuestion).toBe('Any pests visible?');
    });

    it('respondFollowUp moves WAITING_FARMER -> EXPERT_WORKING and records the answer', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.WAITING_FARMER, farmerId: 'farmer-1' }));
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.respondFollowUp('case-1', 'farmer-1', { answer: 'Yes, tiny white bugs.' });
      expect(result.status).toBe(CaseStatus.EXPERT_WORKING);
      expect(result.followUpResponse).toBe('Yes, tiny white bugs.');
    });

    it('respondFollowUp refuses a farmer who does not own the case', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.WAITING_FARMER, farmerId: 'farmer-1' }));

      await expect(service.respondFollowUp('case-1', 'someone-else', { answer: 'x' })).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('answer / confirm / dispute', () => {
    it('answer moves EXPERT_WORKING -> ANSWERED and records resolutionNotes', async () => {
      prisma.case.findUnique.mockResolvedValue(
        buildCase({ status: CaseStatus.EXPERT_WORKING, assignedExpertId: 'expert-1' }),
      );
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.answer('case-1', 'expert-1', { resolutionNotes: 'Spray neem oil.' });
      expect(result.status).toBe(CaseStatus.ANSWERED);
      expect(result.resolutionNotes).toBe('Spray neem oil.');
    });

    it('practiceDone records an entry on an answered case, keeps it ANSWERED and tells the expert', async () => {
      const caseEvent = { create: jest.fn().mockResolvedValue({}) };
      Object.assign(prisma, { caseEvent });
      prisma.case.findUnique.mockResolvedValue(
        buildCase({ status: CaseStatus.ANSWERED, farmerId: 'farmer-1', assignedExpertId: 'expert-1', caseNumber: 'CASE-1' }),
      );

      const result = await service.practiceDone('case-1', 'farmer-1', { note: '  Sprayed on Monday  ', photos: 2 });
      expect(result.status).toBe(CaseStatus.ANSWERED);
      expect(prisma.case.update).not.toHaveBeenCalled();
      expect(caseEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ caseId: 'case-1', kind: 'PRACTICE_DONE', actorId: 'farmer-1', text: expect.stringContaining('Sprayed on Monday') }),
      });
      expect(caseEvent.create.mock.calls[0][0].data.text).toContain('+2 photos');
      expect(notifications.create).toHaveBeenCalledWith('expert-1', 'case.practice.done', expect.anything(), expect.anything(), '/expert/cases/case-1');
    });

    it('practiceDone is refused unless the case is answered, and for another farmer', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.EXPERT_WORKING, farmerId: 'farmer-1' }));
      await expect(service.practiceDone('case-1', 'farmer-1', { note: 'Done' })).rejects.toBeInstanceOf(BadRequestException);
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.ANSWERED, farmerId: 'farmer-1' }));
      await expect(service.practiceDone('case-1', 'someone-else', { note: 'Done' })).rejects.toBeInstanceOf(ForbiddenException);
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('addExpertVoice stores the recording on the history and tells the farmer', async () => {
      const caseEvent = { create: jest.fn().mockResolvedValue({}) };
      Object.assign(prisma, { caseEvent });
      Object.assign(uploads, { uploadCaseVoice: jest.fn().mockResolvedValue('https://files/voice.webm') });
      prisma.case.findUnique.mockResolvedValue(
        buildCase({ status: CaseStatus.EXPERT_WORKING, farmerId: 'farmer-1', assignedExpertId: 'expert-1', caseNumber: 'CASE-1' }),
      );
      const result = await service.addExpertVoice('case-1', 'expert-1', { size: 10 } as Express.Multer.File);
      expect(result.mediaUrl).toBe('https://files/voice.webm');
      expect(caseEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ kind: 'EXPERT_VOICE', actorId: 'expert-1', mediaUrl: 'https://files/voice.webm' }),
      });
      expect(notifications.create).toHaveBeenCalledWith('farmer-1', 'case.voice', expect.anything(), expect.anything(), '/cases/case-1');
    });

    it('addExpertVoice is refused for another expert or once the case is not being worked on', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.EXPERT_WORKING, assignedExpertId: 'expert-1' }));
      await expect(service.addExpertVoice('case-1', 'expert-2', {} as Express.Multer.File)).rejects.toBeInstanceOf(ForbiddenException);
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.ANSWERED, assignedExpertId: 'expert-1' }));
      await expect(service.addExpertVoice('case-1', 'expert-1', {} as Express.Multer.File)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('confirm closes the case as RESOLVED', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.ANSWERED, farmerId: 'farmer-1' }));
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.confirm('case-1', 'farmer-1');
      expect(result.status).toBe(CaseStatus.CLOSED);
      expect(result.closureReason).toBe(ClosureReason.RESOLVED);
    });

    it('confirm triggers Knowledge Article auto-generation from the closed case', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.ANSWERED, farmerId: 'farmer-1' }));
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      await service.confirm('case-1', 'farmer-1');
      expect(knowledge.createDraftFromCase).toHaveBeenCalledWith(
        expect.objectContaining({ status: CaseStatus.CLOSED, closureReason: ClosureReason.RESOLVED }),
      );
    });

    it('dispute sends an answered case back to EXPERT_WORKING', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.ANSWERED, farmerId: 'farmer-1' }));
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.dispute('case-1', 'farmer-1');
      expect(result.status).toBe(CaseStatus.EXPERT_WORKING);
    });

    it('refuses to confirm a case that is not ANSWERED', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.EXPERT_WORKING, farmerId: 'farmer-1' }));

      await expect(service.confirm('case-1', 'farmer-1')).rejects.toThrow(BadRequestException);
    });
  });

  describe('abandon', () => {
    it('closes a WAITING_FARMER case as ABANDONED', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.WAITING_FARMER }));
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.abandon('case-1', 'admin-1');
      expect(result.status).toBe(CaseStatus.CLOSED);
      expect(result.closureReason).toBe(ClosureReason.ABANDONED);
    });

    it('refuses to abandon a case that is not WAITING_FARMER', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.EXPERT_WORKING }));

      await expect(service.abandon('case-1', 'admin-1')).rejects.toThrow(BadRequestException);
    });

    it('allows a system-triggered abandon with no actor (the scheduler sweep)', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ status: CaseStatus.WAITING_FARMER }));
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.abandon('case-1');
      expect(result.status).toBe(CaseStatus.CLOSED);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ actorId: undefined, metadata: { trigger: 'scheduler' } }),
      );
    });
  });

  describe('confirmPriority', () => {
    it('refuses when the case never requested priority', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ priorityRequested: false }));

      await expect(service.confirmPriority('case-1', 'mod-1', { approve: true })).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.case.update).not.toHaveBeenCalled();
    });

    it('sets isPriority and priorityConfirmedBy on approval', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ priorityRequested: true }));
      prisma.case.update.mockImplementation(({ data }) => Promise.resolve(buildCase({ ...data })));

      const result = await service.confirmPriority('case-1', 'mod-1', { approve: true });
      expect(result.isPriority).toBe(true);
      expect(result.priorityConfirmedBy).toBe('mod-1');
    });
  });

  describe('findStaleWaitingFarmer', () => {
    it('queries only WAITING_FARMER cases updated before the cutoff', async () => {
      prisma.case.findMany.mockResolvedValue([{ id: 'case-1' }]);
      const cutoff = new Date('2026-01-01');

      const result = await service.findStaleWaitingFarmer(cutoff);

      expect(prisma.case.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: CaseStatus.WAITING_FARMER, updatedAt: { lt: cutoff } },
        }),
      );
      expect(result).toEqual([{ id: 'case-1' }]);
    });
  });

  describe('getById access control', () => {
    it('returns the case to its owning farmer', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ farmerId: 'farmer-1' }));
      const result = await service.getById('case-1', { userId: 'farmer-1', role: Role.FARMER });
      expect(result.id).toBe('case-1');
    });

    it('returns the case to its assigned expert', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ assignedExpertId: 'expert-1' }));
      const result = await service.getById('case-1', { userId: 'expert-1', role: Role.EXPERT });
      expect(result.id).toBe('case-1');
    });

    it('returns the case to Moderator/Administrator staff regardless of ownership', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ farmerId: 'farmer-1', assignedExpertId: 'expert-1' }));
      const result = await service.getById('case-1', { userId: 'mod-1', role: Role.MODERATOR });
      expect(result.id).toBe('case-1');
    });

    it('gives the assigned expert and staff the farmer contact, but never sends it back to the farmer', async () => {
      prisma.user.findUnique.mockResolvedValue({ name: 'Ravi', mobileNumber: '9000000001', userCode: 'HHC-0001' });
      prisma.case.findUnique.mockResolvedValue(buildCase({ farmerId: 'farmer-1', assignedExpertId: 'expert-1' }));
      const forExpert = await service.getById('case-1', { userId: 'expert-1', role: Role.EXPERT });
      expect(forExpert).toHaveProperty('farmerContact', { name: 'Ravi', mobileNumber: '9000000001', userCode: 'HHC-0001' });
      const forFarmer = await service.getById('case-1', { userId: 'farmer-1', role: Role.FARMER });
      expect(forFarmer).not.toHaveProperty('farmerContact');
    });

    it('refuses an unrelated farmer', async () => {
      prisma.case.findUnique.mockResolvedValue(buildCase({ farmerId: 'farmer-1' }));
      await expect(service.getById('case-1', { userId: 'someone-else', role: Role.FARMER })).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('throws NotFoundException for a case that does not exist', async () => {
      prisma.case.findUnique.mockResolvedValue(null);
      await expect(service.getById('missing', { userId: 'farmer-1', role: Role.FARMER })).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
