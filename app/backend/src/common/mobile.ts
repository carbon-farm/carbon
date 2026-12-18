import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

// Indian mobile numbers are kept as 10 digits (testers 17/12: the box accepted more than 10).
// "+91 98765 43210", "09876543210" and "919876543210" all mean 9876543210; anything else that is
// not exactly 10 digits is refused.
export function canonicalMobile(input: unknown): unknown {
  if (typeof input !== 'string') return input;
  const trimmed = input.trim();
  if (!/^[+\d][\d\s\-]*$/.test(trimmed)) return trimmed;
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

// Every way an account created before this rule may have stored the same number.
export function mobileVariants(tenDigits: string): string[] {
  return [tenDigits, `+91${tenDigits}`, `91${tenDigits}`, `0${tenDigits}`];
}

export function NormalizedMobile() {
  return applyDecorators(
    Transform(({ value }) => canonicalMobile(value)),
    Matches(/^[6-9]\d{9}$/, { message: 'Enter a 10-digit mobile number / 10 అంకెల మొబైల్ నంబర్ ఇవ్వండి' }),
  );
}
