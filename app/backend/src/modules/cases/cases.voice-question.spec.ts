import { CaseStatus } from '@prisma/client';
import { CasesService } from './cases.service';

// A spoken follow-up question must leave the case waiting for the farmer, like a typed one;
// a spoken piece of advice must not.
describe('CasesService.addExpertVoice', () => {
  const prisma = {
    case: { findUnique: jest.fn(), update: jest.fn() },
    caseEvent: { create: jest.fn() },
  };
  const uploads = { uploadCaseVoice: jest.fn().mockResolvedValue('https://example.test/voice.webm') };
  const audit = { log: jest.fn() };
  const notifications = { create: jest.fn() };
  let service: CasesService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = Object.create(CasesService.prototype) as CasesService;
    Object.assign(service, { prisma, uploads, audit, notifications });
    prisma.case.findUnique.mockResolvedValue({
      id: 'c1',
      assignedExpertId: 'e1',
      farmerId: 'f1',
      status: CaseStatus.EXPERT_WORKING,
      caseNumber: 'CASE-1',
    });
  });

  it('keeps the case with the expert for advice', async () => {
    await service.addExpertVoice('c1', 'e1', {} as Express.Multer.File);
    expect(prisma.case.update).not.toHaveBeenCalled();
    expect(notifications.create.mock.calls[0][1]).toBe('case.voice');
  });

  it('waits for the farmer when it is a question', async () => {
    await service.addExpertVoice('c1', 'e1', {} as Express.Multer.File, true);
    expect(prisma.case.update.mock.calls[0][0].data.status).toBe(CaseStatus.WAITING_FARMER);
    expect(prisma.caseEvent.create).toHaveBeenCalledTimes(2);
    expect(notifications.create.mock.calls[0][1]).toBe('case.followup.requested');
  });
});
