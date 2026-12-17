import { apiRequest, apiUpload } from './client';

export type BookingMode = 'EXISTING_CROP' | 'PLANNING';

export interface ProductBooking {
  id: string;
  mode: BookingMode;
  cropName: string | null;
  cropAge: string | null;
  variety: string | null;
  extent: string | null;
  note: string | null;
  photoUrls: string[];
  createdAt: string;
  product: { id: string; name: string };
  order?: { id: string; orderNumber: string } | null;
  user?: { name: string; mobileNumber: string; userCode: string };
}

export interface BookingInput {
  productId: string;
  mode: BookingMode;
  cropName?: string;
  cropAge?: string;
  variety?: string;
  extent?: string;
  note?: string;
}

export function createBooking(token: string, data: BookingInput) {
  return apiRequest<ProductBooking>('/product-bookings', { method: 'POST', body: data, token });
}

export function uploadBookingPhoto(token: string, id: string, file: File) {
  return apiUpload<ProductBooking>(`/product-bookings/${id}/photos`, file, token);
}

export function listAllBookings(token: string) {
  return apiRequest<ProductBooking[]>('/product-bookings', { token });
}
