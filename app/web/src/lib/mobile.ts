// Indian mobile numbers are exactly 10 digits (testers 17/12: the box took more). Whatever is
// typed or pasted ("+91 98765 43210", "098765 43210") is reduced to the 10 digits.
export function limitMobile(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91') && digits.length <= 12) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.slice(0, 10);
}
