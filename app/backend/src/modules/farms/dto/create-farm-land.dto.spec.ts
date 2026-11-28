import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateFarmLandDto } from './create-farm-land.dto';

describe('CreateFarmLandDto', () => {
  it('accepts a valid Farm/Land parcel', async () => {
    const dto = plainToInstance(CreateFarmLandDto, {
      label: 'North field',
      address: 'Guntur, Andhra Pradesh',
      landSizeAcres: 2,
      primaryCrops: ['Chilli'],
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('rejects a non-positive land size', async () => {
    const dto = plainToInstance(CreateFarmLandDto, {
      label: 'North field',
      address: 'Guntur, Andhra Pradesh',
      landSizeAcres: 0,
      primaryCrops: ['Chilli'],
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'landSizeAcres')).toBe(true);
  });

  it('rejects an empty primaryCrops list — a parcel with no declared crop is not useful data', async () => {
    const dto = plainToInstance(CreateFarmLandDto, {
      label: 'North field',
      address: 'Guntur, Andhra Pradesh',
      landSizeAcres: 2,
      primaryCrops: [],
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'primaryCrops')).toBe(true);
  });

  it('checks each crop detail: status and a real YYYY-MM-DD date only, no unknown fields', async () => {
    const base = { label: 'North field', address: 'Guntur, Andhra Pradesh', landSizeAcres: 2, primaryCrops: ['Chilli'] };
    const check = async (detail: Record<string, unknown>) =>
      (await validate(plainToInstance(CreateFarmLandDto, { ...base, cropDetails: [detail] }), { whitelist: true, forbidNonWhitelisted: true })).length;
    expect(await check({ crop: 'Chilli', variety: 'Teja', status: 'PLANTED', date: '2026-10-01' })).toBe(0);
    expect(await check({ crop: 'Chilli' })).toBe(0);
    expect(await check({ crop: 'Chilli', status: 'SOWN' })).toBe(1);
    expect(await check({ crop: 'Chilli', date: '2026-02-30' })).toBe(1);
    expect(await check({ crop: 'Chilli', date: '01-10-2026' })).toBe(1);
    expect(await check({ crop: 'Chilli', variety: 'x'.repeat(81) })).toBe(1);
    expect(await check({ crop: 'Chilli', somethingElse: 1 })).toBe(1);
    expect(await check({ variety: 'no crop name' })).toBe(1);
  });
});
