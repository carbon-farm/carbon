import { Body, Controller, Get, Param, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { ProductBookingsService } from './product-bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { MAX_FILE_SIZE_BYTES } from '../uploads/uploads.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('product-bookings')
export class ProductBookingsController {
  constructor(private readonly service: ProductBookingsService) {}

  @Roles(Role.MEMBER)
  @Post()
  create(@Body() dto: CreateBookingDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.create(user.userId, dto);
  }

  @Roles(Role.MEMBER)
  @Post(':id/photos')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_SIZE_BYTES } }))
  addPhoto(@Param('id') id: string, @UploadedFile() file: Express.Multer.File, @CurrentUser() user: AuthenticatedUser) {
    return this.service.addPhoto(user.userId, id, file);
  }

  @Roles(Role.MEMBER)
  @Get('mine')
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listMine(user.userId);
  }

  @Roles(Role.ADMINISTRATOR, Role.MODERATOR)
  @Get()
  all() {
    return this.service.listAll();
  }
}
