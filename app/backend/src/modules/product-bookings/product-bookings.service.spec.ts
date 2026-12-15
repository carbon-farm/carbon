import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { BookingMode } from '@prisma/client';
import { ProductBookingsService } from './product-bookings.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UploadsService } from '../uploads/uploads.service';

describe('ProductBookingsService', () => {
  let prisma: { product: { findUnique: jest.Mock }; productBooking: { create: jest.Mock; findUnique: jest.Mock; update: jest.Mock } };
  let notifications: { notifyRole: jest.Mock };
  let uploads: { uploadBookingPhoto: jest.Mock };
  let service: ProductBookingsService;

  beforeEach(() => {
    prisma = {
      product: { findUnique: jest.fn() },
      productBooking: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    };
    notifications = { notifyRole: jest.fn().mockResolvedValue(undefined) };
    uploads = { uploadBookingPhoto: jest.fn().mockResolvedValue('https://files/p.jpg') };
    service = new ProductBookingsService(
      prisma as unknown as PrismaService,
      { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService,
      notifications as unknown as NotificationsService,
      uploads as unknown as UploadsService,
    );
  });

  const booking = { id: 'b1', product: { name: 'GLT' }, user: { name: 'Ravi', userCode: 'HHC-1' } };

  it('saves the crop details for an existing crop and tells the administrators', async () => {
    prisma.product.findUnique.mockResolvedValue({ id: 'p1', isActive: true, requiresBookingDetails: true });
    prisma.productBooking.create.mockResolvedValue(booking);
    await service.create('u1', { productId: 'p1', mode: BookingMode.EXISTING_CROP, cropName: ' Chilli ', cropAge: '45 days', variety: 'Teja', extent: '2 acres' });
    expect(prisma.productBooking.create.mock.calls[0][0].data).toMatchObject({ cropName: 'Chilli', cropAge: '45 days', variety: 'Teja', extent: '2 acres' });
    expect(notifications.notifyRole).toHaveBeenCalledWith('ADMINISTRATOR', 'product.booking', expect.anything(), expect.anything(), '/admin/bookings');
  });

  it('drops crop fields when the member is only planning', async () => {
    prisma.product.findUnique.mockResolvedValue({ id: 'p1', isActive: true, requiresBookingDetails: true });
    prisma.productBooking.create.mockResolvedValue(booking);
    await service.create('u1', { productId: 'p1', mode: BookingMode.PLANNING, cropName: 'ignored' });
    expect(prisma.productBooking.create.mock.calls[0][0].data).toMatchObject({ cropName: null, cropAge: null, variety: null, extent: null });
  });

  it('refuses a product that is not a booking product, or one that is gone', async () => {
    prisma.product.findUnique.mockResolvedValue({ id: 'p1', isActive: true, requiresBookingDetails: false });
    await expect(service.create('u1', { productId: 'p1', mode: BookingMode.PLANNING })).rejects.toBeInstanceOf(BadRequestException);
    prisma.product.findUnique.mockResolvedValue(null);
    await expect(service.create('u1', { productId: 'p1', mode: BookingMode.PLANNING })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('only the owner can add photos, and at most six', async () => {
    prisma.productBooking.findUnique.mockResolvedValue({ id: 'b1', userId: 'u1', photoUrls: [] });
    await expect(service.addPhoto('u2', 'b1', {} as Express.Multer.File)).rejects.toBeInstanceOf(ForbiddenException);
    prisma.productBooking.findUnique.mockResolvedValue({ id: 'b1', userId: 'u1', photoUrls: ['1', '2', '3', '4', '5', '6'] });
    await expect(service.addPhoto('u1', 'b1', {} as Express.Multer.File)).rejects.toBeInstanceOf(BadRequestException);
    prisma.productBooking.findUnique.mockResolvedValue({ id: 'b1', userId: 'u1', photoUrls: [] });
    prisma.productBooking.update.mockResolvedValue({});
    await service.addPhoto('u1', 'b1', {} as Express.Multer.File);
    expect(prisma.productBooking.update).toHaveBeenCalledWith({ where: { id: 'b1' }, data: { photoUrls: { push: 'https://files/p.jpg' } } });
  });
});
