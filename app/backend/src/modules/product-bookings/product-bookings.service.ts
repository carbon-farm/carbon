import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BookingMode, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UploadsService } from '../uploads/uploads.service';
import { bi } from '../../common/i18n';
import { CreateBookingDto } from './dto/create-booking.dto';

const MAX_PHOTOS = 6;

// A member books a booking-type product (e.g. GLT) by telling us about their crop, or that they
// are still planning one. Administrators and moderators see the requests and contact the member.
@Injectable()
export class ProductBookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly uploads: UploadsService,
  ) {}

  async create(userId: string, dto: CreateBookingDto) {
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product || !product.isActive) {
      throw new NotFoundException(bi('Product not found', 'ఉత్పత్తి కనుగొనబడలేదు'));
    }
    if (!product.requiresBookingDetails) {
      throw new BadRequestException(bi('This product does not need a booking form', 'ఈ ఉత్పత్తికి బుకింగ్ ఫారం అవసరం లేదు'));
    }
    const existingCrop = dto.mode === BookingMode.EXISTING_CROP;
    const booking = await this.prisma.productBooking.create({
      data: {
        userId,
        productId: product.id,
        mode: dto.mode,
        cropName: existingCrop ? dto.cropName?.trim() : null,
        cropAge: existingCrop ? dto.cropAge?.trim() : null,
        variety: existingCrop ? dto.variety?.trim() : null,
        extent: existingCrop ? dto.extent?.trim() : null,
        note: dto.note?.trim() || null,
      },
      include: { product: { select: { name: true } }, user: { select: { name: true, userCode: true } } },
    });
    await this.audit.log({
      actorId: userId,
      action: 'product.booking.create',
      entityType: 'ProductBooking',
      entityId: booking.id,
      metadata: { productId: product.id, mode: dto.mode },
    });
    const who = booking.user.userCode ?? booking.user.name;
    await this.notifications.notifyRole(
      Role.ADMINISTRATOR,
      'product.booking',
      bi('New booking request', 'కొత్త బుకింగ్ అభ్యర్థన'),
      bi(`${who} — ${booking.product.name}`, `${who} — ${booking.product.name}`),
      '/admin/bookings',
    );
    return booking;
  }

  // Photos are added one at a time after the booking exists; the member can only add to their own.
  async addPhoto(userId: string, bookingId: string, file: Express.Multer.File) {
    const booking = await this.prisma.productBooking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new NotFoundException(bi('Booking not found', 'బుకింగ్ కనుగొనబడలేదు'));
    if (booking.userId !== userId) {
      throw new ForbiddenException(bi('This booking does not belong to you', 'ఈ బుకింగ్ మీది కాదు'));
    }
    if (booking.photoUrls.length >= MAX_PHOTOS) {
      throw new BadRequestException(bi(`At most ${MAX_PHOTOS} photos`, `గరిష్టంగా ${MAX_PHOTOS} ఫోటోలు`));
    }
    const url = await this.uploads.uploadBookingPhoto(bookingId, file);
    return this.prisma.productBooking.update({ where: { id: bookingId }, data: { photoUrls: { push: url } } });
  }

  listMine(userId: string) {
    return this.prisma.productBooking.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { product: { select: { id: true, name: true } } },
    });
  }

  // Staff: every booking with who asked, so they can ring the member.
  listAll() {
    return this.prisma.productBooking.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      include: {
        product: { select: { id: true, name: true } },
        order: { select: { id: true, orderNumber: true } },
        user: { select: { name: true, mobileNumber: true, userCode: true } },
      },
    });
  }
}
