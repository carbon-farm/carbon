import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { canonicalMobile, mobileVariants } from './mobile';
import { LoginDto } from '../modules/auth/dto/login.dto';

describe('mobile numbers', () => {
  it.each([
    ['9876543210', '9876543210'],
    ['+91 98765 43210', '9876543210'],
    ['+919876543210', '9876543210'],
    ['919876543210', '9876543210'],
    ['09876543210', '9876543210'],
    ['98765-43210', '9876543210'],
  ])('%s means %s', (input, expected) => {
    expect(canonicalMobile(input)).toBe(expected);
  });

  it('lists every way an older account may have stored the number', () => {
    expect(mobileVariants('9876543210')).toEqual(['9876543210', '+919876543210', '919876543210', '09876543210']);
  });

  const check = async (mobileNumber: string) => validate(plainToInstance(LoginDto, { mobileNumber, password: 'x' }));

  it('accepts exactly 10 digits however it is typed', async () => {
    expect(await check('+91 98765 43210')).toHaveLength(0);
    expect(await check('9876543210')).toHaveLength(0);
  });

  it('refuses more than 10 digits, fewer than 10, or letters', async () => {
    expect((await check('98765432101')).length).toBeGreaterThan(0);
    expect((await check('987654321012')).length).toBeGreaterThan(0);
    expect((await check('98765432')).length).toBeGreaterThan(0);
    expect((await check('not-a-number')).length).toBeGreaterThan(0);
    expect((await check('1234567890')).length).toBeGreaterThan(0); // Indian mobiles start 6-9
  });
});
