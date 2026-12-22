import { Query, Body, Controller, Get, Param, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { MAX_FILE_SIZE_BYTES } from '../uploads/uploads.service';
import { CasesService } from './cases.service';
import { CreateCaseDto } from './dto/create-case.dto';
import { UpdateCaseDto } from './dto/update-case.dto';
import { AssignCaseDto } from './dto/assign-case.dto';
import { RequestFollowUpDto, RespondFollowUpDto } from './dto/follow-up.dto';
import { PracticeDoneDto } from './dto/practice-done.dto';
import { AnswerCaseDto } from './dto/answer-case.dto';
import { ConfirmPriorityDto } from './dto/confirm-priority.dto';
import { RemoveEvidenceDto } from './dto/remove-evidence.dto';
import { SetCategoryDto } from './dto/set-category.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { MembershipGuard } from '../../common/guards/membership.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard, MembershipGuard)
@Controller('cases')
export class CasesController {
  constructor(private readonly casesService: CasesService) {}

  @Roles(Role.MEMBER)
  @Post()
  createDraft(@Body() dto: CreateCaseDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.createDraft(user.userId, dto);
  }

  @Roles(Role.MEMBER)
  @Get('mine')
  listMine(@CurrentUser() user: AuthenticatedUser) {
    return this.casesService.listMine(user.userId);
  }

  @Roles(Role.EXPERT)
  @Get('assigned')
  listAssigned(@CurrentUser() user: AuthenticatedUser) {
    return this.casesService.listAssigned(user.userId);
  }

  @Roles(Role.MODERATOR, Role.ADMINISTRATOR)
  @Get('queue')
  listQueue() {
    return this.casesService.listQueue();
  }

  // Kept below the fixed /mine, /assigned, /queue routes deliberately —
  // NestJS matches in declaration order, and :id would otherwise swallow
  // those static paths as case IDs.
  // The whole conversation on a case (what was asked, answered and disputed, in order).
  @Get(':id/history')
  history(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.history(id, { userId: user.userId, role: user.role as Role });
  }

  @Get(':id')
  getById(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.getById(id, { userId: user.userId, role: user.role as Role });
  }

  @Roles(Role.MEMBER)
  @Patch(':id')
  updateDraft(@Param('id') id: string, @Body() dto: UpdateCaseDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.updateDraft(id, user.userId, dto);
  }

  @Roles(Role.MEMBER)
  @Post(':id/evidence')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_SIZE_BYTES } }))
  uploadEvidence(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.casesService.addEvidenceMedia(id, user.userId, file);
  }

  @Roles(Role.EXPERT)
  @Post(':id/voice')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_SIZE_BYTES } }))
  uploadVoice(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthenticatedUser,
    @Query('asQuestion') asQuestion?: string,
  ) {
    return this.casesService.addExpertVoice(id, user.userId, file, asQuestion === 'true');
  }

  // POST rather than DELETE: the photo is named in the body, and addresses do not fit a URL path.
  @Roles(Role.MEMBER)
  @Post(':id/evidence/remove')
  removeEvidence(@Param('id') id: string, @Body() dto: RemoveEvidenceDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.removeEvidenceMedia(id, user.userId, dto.url);
  }

  @Roles(Role.MODERATOR, Role.EXPERT)
  @Patch(':id/category')
  setCategory(@Param('id') id: string, @Body() dto: SetCategoryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.setCategory(id, { userId: user.userId, role: user.role as Role }, dto.categoryId);
  }

  @Roles(Role.MEMBER)
  @Post(':id/submit')
  submit(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.submit(id, user.userId);
  }

  @Roles(Role.MODERATOR)
  @Post(':id/review')
  startReview(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.startReview(id, user.userId);
  }

  @Roles(Role.MODERATOR)
  @Post(':id/assign')
  assign(@Param('id') id: string, @Body() dto: AssignCaseDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.assign(id, user.userId, dto);
  }

  @Roles(Role.MODERATOR, Role.ADMINISTRATOR)
  @Post(':id/priority')
  confirmPriority(@Param('id') id: string, @Body() dto: ConfirmPriorityDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.confirmPriority(id, user.userId, dto);
  }

  @Roles(Role.EXPERT)
  @Post(':id/start-work')
  startWork(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.startWork(id, user.userId);
  }

  @Roles(Role.EXPERT)
  @Post(':id/request-followup')
  requestFollowUp(
    @Param('id') id: string,
    @Body() dto: RequestFollowUpDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.casesService.requestFollowUp(id, user.userId, dto);
  }

  @Roles(Role.MEMBER)
  @Post(':id/respond-followup')
  respondFollowUp(
    @Param('id') id: string,
    @Body() dto: RespondFollowUpDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.casesService.respondFollowUp(id, user.userId, dto);
  }

  @Roles(Role.MEMBER)
  @Post(':id/practice-done')
  practiceDone(@Param('id') id: string, @Body() dto: PracticeDoneDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.practiceDone(id, user.userId, dto);
  }

  @Roles(Role.EXPERT)
  @Post(':id/answer')
  answer(@Param('id') id: string, @Body() dto: AnswerCaseDto, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.answer(id, user.userId, dto);
  }

  @Roles(Role.MEMBER)
  @Post(':id/confirm')
  confirm(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.confirm(id, user.userId);
  }

  @Roles(Role.MEMBER)
  @Post(':id/dispute')
  dispute(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.dispute(id, user.userId);
  }

  @Roles(Role.ADMINISTRATOR)
  @Post(':id/abandon')
  abandon(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.casesService.abandon(id, user.userId);
  }
}
