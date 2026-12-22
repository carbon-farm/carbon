import type { CropDetail } from '../lib/cropAge';
import { apiRequest, apiUpload } from './client';

export type CaseStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'ASSIGNED'
  | 'EXPERT_WORKING'
  | 'WAITING_FARMER'
  | 'ANSWERED'
  | 'FARMER_CONFIRMED'
  | 'REOPENED'
  | 'CLOSED';

export type ClosureReason = 'RESOLVED' | 'ABANDONED';

export interface Case {
  id: string;
  caseNumber: string | null;
  farmerId: string;
  farmLandId: string;
  // The parcel as the backend sends it; the extra fields are what moderators and experts need.
  farmLand: {
    id: string;
    label: string;
    address?: string;
    landSizeAcres?: number;
    primaryCrops?: string[];
    cropAddedAt?: Record<string, string> | null;
    cropDetails?: Record<string, CropDetail> | null;
    latitude?: number | null;
    longitude?: number | null;
    createdAt?: string;
  };
  categoryId: string;
  category: { id: string; name: string };
  cropId: string | null;
  crop: { id: string; name: string } | null;
  // A crop typed by the farmer because it was not in the list (used when cropId is empty).
  cropName: string | null;
  // Set when this case is a follow-up: "the earlier advice did not work".
  relatedCaseId: string | null;
  relatedCase?: { id: string; caseNumber: string | null } | null;
  // Sent only to the assigned expert and staff, never back to the farmer.
  // Sent in the moderator queue and the expert's list so they can see who to call.
  farmer?: { name: string; mobileNumber: string; userCode: string };
  farmerContact?: { name: string; mobileNumber: string; userCode: string } | null;
  problemDescription: string;
  evidenceNotes: string | null;
  evidenceMediaUrls: string[];
  status: CaseStatus;
  closureReason: ClosureReason | null;
  assignedExpertId: string | null;
  priorityRequested: boolean;
  isPriority: boolean;
  followUpQuestion: string | null;
  followUpResponse: string | null;
  resolutionNotes: string | null;
  submittedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  knowledgeArticle: { id: string; title: string; status: 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED' } | null;
}

export function listMyCases(token: string) {
  return apiRequest<Case[]>('/cases/mine', { token });
}

export function listAssignedCases(token: string) {
  return apiRequest<Case[]>('/cases/assigned', { token });
}

export function listQueueCases(token: string) {
  return apiRequest<Case[]>('/cases/queue', { token });
}

export interface CaseEvent {
  id: string;
  caseId: string;
  caseNumber: string | null;
  kind: 'SUBMITTED' | 'ASSIGNED' | 'FOLLOW_UP_ASKED' | 'FOLLOW_UP_ANSWERED' | 'ANSWERED' | 'DISPUTED' | 'CONFIRMED' | 'PRACTICE_DONE' | 'EXPERT_VOICE';
  text: string | null;
  // A recorded voice message (kind EXPERT_VOICE): the audio file's address.
  mediaUrl?: string | null;
  createdAt: string;
  actorName: string | null;
  actorRole: string | null;
}

// The conversation on a case, oldest first (what was asked, answered, disputed).
export function getCaseHistory(token: string, id: string) {
  return apiRequest<CaseEvent[]>(`/cases/${id}/history`, { token });
}

export function getCase(token: string, id: string) {
  return apiRequest<Case>(`/cases/${id}`, { token });
}

export function createCaseDraft(
  token: string,
  data: {
    farmLandId: string;
    categoryId: string;
    cropId?: string;
    cropName?: string;
    relatedCaseId?: string;
    problemDescription: string;
    evidenceNotes?: string;
    requestPriority?: boolean;
  },
) {
  return apiRequest<Case>('/cases', { method: 'POST', body: data, token });
}

export function updateCaseDraft(
  token: string,
  id: string,
  data: { farmLandId?: string; categoryId?: string; problemDescription?: string; evidenceNotes?: string },
) {
  return apiRequest<Case>(`/cases/${id}`, { method: 'PATCH', body: data, token });
}

export function submitCase(token: string, id: string) {
  return apiRequest<Case>(`/cases/${id}/submit`, { method: 'POST', token });
}

export function respondToFollowUp(token: string, id: string, answer: string) {
  return apiRequest<Case>(`/cases/${id}/respond-followup`, { method: 'POST', body: { answer }, token });
}

export function recordPracticeDone(token: string, id: string, note: string, photos: number) {
  return apiRequest<Case>(`/cases/${id}/practice-done`, { method: 'POST', body: { note, photos }, token });
}

export function confirmCase(token: string, id: string) {
  return apiRequest<Case>(`/cases/${id}/confirm`, { method: 'POST', token });
}

export function disputeCase(token: string, id: string) {
  return apiRequest<Case>(`/cases/${id}/dispute`, { method: 'POST', token });
}

export function startReviewCase(token: string, id: string) {
  return apiRequest<Case>(`/cases/${id}/review`, { method: 'POST', token });
}

export function assignCase(token: string, id: string, expertId: string) {
  return apiRequest<Case>(`/cases/${id}/assign`, { method: 'POST', body: { expertId }, token });
}

export function startWorkCase(token: string, id: string) {
  return apiRequest<Case>(`/cases/${id}/start-work`, { method: 'POST', token });
}

export function requestFollowUpOnCase(token: string, id: string, question: string) {
  return apiRequest<Case>(`/cases/${id}/request-followup`, { method: 'POST', body: { question }, token });
}

export function answerCase(token: string, id: string, resolutionNotes: string) {
  return apiRequest<Case>(`/cases/${id}/answer`, { method: 'POST', body: { resolutionNotes }, token });
}

export function removeCaseEvidence(token: string, id: string, url: string) {
  return apiRequest<Case>(`/cases/${id}/evidence/remove`, { method: 'POST', body: { url }, token });
}

export function setCaseCategory(token: string, id: string, categoryId: string) {
  return apiRequest<Case>(`/cases/${id}/category`, { method: 'PATCH', body: { categoryId }, token });
}

export function uploadExpertVoice(token: string, id: string, file: File, asQuestion = false) {
  return apiUpload<{ mediaUrl: string }>(`/cases/${id}/voice${asQuestion ? '?asQuestion=true' : ''}`, file, token);
}

export function uploadCaseEvidence(token: string, id: string, file: File) {
  return apiUpload<Case>(`/cases/${id}/evidence`, file, token);
}
