import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { bi } from '../../common/i18n';
import { CreateFarmLandDto } from './dto/create-farm-land.dto';
import { CropDetailDto } from './dto/crop-detail.dto';
import { UpdateFarmLandDto } from './dto/update-farm-land.dto';

// lower-cased, trimmed crop name: the key crops are dated under
const cropKey = (name: string) => name.trim().toLowerCase();

const DAY_MS = 86_400_000;

// The list the app sends -> what is stored: only crops that are on the parcel, only entries that
// say something, and a date only together with "planted" or "planning" (otherwise it means nothing).
function storedCropDetails(list: CropDetailDto[], crops: string[], now: Date) {
  const onParcel = new Set(crops.map(cropKey));
  // one day of slack: the farmer's "today" can be ahead of the server's
  const latestPlanted = new Date(now.getTime() + DAY_MS).toISOString().slice(0, 10);
  const entries: [string, Record<string, string>][] = [];
  for (const item of list) {
    const key = cropKey(item.crop);
    if (!onParcel.has(key)) continue;
    const variety = item.variety?.trim();
    if (item.status === 'PLANTED' && item.date && item.date > latestPlanted) {
      throw new BadRequestException(
        bi('The planting date of a planted crop cannot be in the future', 'ఇప్పటికే పెట్టిన పంట తేదీ భవిష్యత్తులో ఉండకూడదు'),
      );
    }
    const value = {
      ...(variety ? { variety } : {}),
      ...(item.status ? { status: item.status } : {}),
      ...(item.status && item.date ? { date: item.date } : {}),
    };
    if (Object.keys(value).length > 0) entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

@Injectable()
export class FarmsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(farmerId: string, dto: CreateFarmLandDto) {
    // The same name, place and size twice is almost always a double tap, never two real parcels.
    const duplicate = await this.prisma.farmLand.findFirst({
      where: { farmerId, archivedAt: null, label: dto.label, address: dto.address, landSizeAcres: dto.landSizeAcres },
    });
    if (duplicate) {
      throw new ConflictException(
        bi('You already have a parcel with this name, place and size', 'ఈ పేరు, ప్రదేశం, పరిమాణంతో మీకు ఇప్పటికే ఒక స్థలం ఉంది'),
      );
    }
    const now = new Date();
    const { cropDetails, ...fields } = dto;
    const farmLand = await this.prisma.farmLand.create({
      data: {
        ...fields,
        farmerId,
        cropAddedAt: Object.fromEntries(dto.primaryCrops.map((c) => [cropKey(c), now.toISOString()])),
        ...(cropDetails ? { cropDetails: storedCropDetails(cropDetails, dto.primaryCrops, now) } : {}),
      },
    });
    await this.audit.log({
      actorId: farmerId,
      action: 'farmland.create',
      entityType: 'FarmLand',
      entityId: farmLand.id,
    });
    return farmLand;
  }

  async listMine(farmerId: string) {
    return this.prisma.farmLand.findMany({
      where: { farmerId, archivedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getOwned(id: string, farmerId: string) {
    const farmLand = await this.prisma.farmLand.findUnique({ where: { id } });
    if (!farmLand) throw new NotFoundException(bi('Farm/Land parcel not found', 'పొలం స్థలం కనుగొనబడలేదు'));
    if (farmLand.farmerId !== farmerId) {
      throw new ForbiddenException(bi('This parcel does not belong to you', 'ఈ స్థలం మీది కాదు'));
    }
    return farmLand;
  }

  async update(id: string, farmerId: string, dto: UpdateFarmLandDto) {
    const existing = await this.getOwned(id, farmerId); // ownership check
    const now = new Date();
    // Crops already on the parcel keep their date; only crops added now start counting from now.
    const { cropDetails, ...fields } = dto;
    const crops = dto.primaryCrops ?? existing.primaryCrops;
    // Details are replaced when sent; when only the crops change, those of removed crops go.
    const details = cropDetails
      ? storedCropDetails(cropDetails, crops, now)
      : dto.primaryCrops && existing.cropDetails
        ? this.detailsStillOnParcel(existing.cropDetails, crops)
        : undefined;
    const data = {
      ...fields,
      ...(dto.primaryCrops ? { cropAddedAt: this.datesAfterChange(existing, dto.primaryCrops, now) } : {}),
      ...(details ? { cropDetails: details } : {}),
    };
    const farmLand = await this.prisma.farmLand.update({ where: { id }, data });
    await this.audit.log({
      actorId: farmerId,
      action: 'farmland.update',
      entityType: 'FarmLand',
      entityId: farmLand.id,
    });
    return farmLand;
  }

  private detailsStillOnParcel(stored: unknown, crops: string[]) {
    const onParcel = new Set(crops.map(cropKey));
    return Object.fromEntries(Object.entries(stored as Record<string, Record<string, string>>).filter(([key]) => onParcel.has(key)));
  }

  private datesAfterChange(existing: { cropAddedAt?: unknown; primaryCrops?: string[]; createdAt?: Date }, crops: string[], now: Date) {
    const stored = existing.cropAddedAt && typeof existing.cropAddedAt === 'object' ? (existing.cropAddedAt as Record<string, string>) : {};
    const before = new Map(Object.entries(stored)); // a Map, so names like "constructor" are only names
    const wasThere = new Set((existing.primaryCrops ?? []).map(cropKey));
    const parcelDate = existing.createdAt ?? now;
    const entries = crops.map((name): [string, string] => {
      const key = cropKey(name);
      return [key, before.get(key) ?? (wasThere.has(key) ? parcelDate.toISOString() : now.toISOString())];
    });
    return Object.fromEntries(entries);
  }

  // A parcel nobody has used is simply deleted. One that has cases or soil samples is hidden
  // instead (archived): deleting it would delete those cases, their advice and the articles made
  // from them along with it.
  async remove(id: string, farmerId: string) {
    await this.getOwned(id, farmerId); // ownership check
    const [cases, samples] = await Promise.all([
      this.prisma.case.count({ where: { farmLandId: id } }),
      this.prisma.soilSample.count({ where: { farmLandId: id } }),
    ]);
    if (cases + samples > 0) {
      await this.prisma.farmLand.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.log({ actorId: farmerId, action: 'farmland.archive', entityType: 'FarmLand', entityId: id, metadata: { cases, samples } });
      return {
        archived: true,
        message: bi(
          'This parcel has cases or soil tests, so it was hidden from your list instead — they stay safe.',
          'ఈ స్థలానికి కేసులు లేదా మట్టి పరీక్షలు ఉన్నాయి, కాబట్టి దాన్ని మీ జాబితా నుండి దాచాము — అవి భద్రంగా ఉంటాయి.',
        ),
      };
    }
    await this.prisma.farmLand.delete({ where: { id } });
    await this.audit.log({ actorId: farmerId, action: 'farmland.delete', entityType: 'FarmLand', entityId: id });
    return { archived: false, message: bi('Farm/Land parcel removed.', 'పొలం స్థలం తీసివేయబడింది.') };
  }
}
