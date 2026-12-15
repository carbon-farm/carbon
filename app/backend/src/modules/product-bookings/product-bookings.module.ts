import { Module } from '@nestjs/common';
import { ProductBookingsController } from './product-bookings.controller';
import { ProductBookingsService } from './product-bookings.service';
import { UploadsModule } from '../uploads/uploads.module';

@Module({
  imports: [UploadsModule],
  controllers: [ProductBookingsController],
  providers: [ProductBookingsService],
})
export class ProductBookingsModule {}
