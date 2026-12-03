export function normalizePhoneNumber(value: string | null | undefined): string | null {
  const input = value?.trim();
  if (!input || !/^(?:\+|00)?[0-9\s().-]+$/.test(input)) return null;

  let digits = input.replace(/\D/g, '');
  const hasInternationalPrefix = input.startsWith('+') || input.startsWith('00');
  if (input.startsWith('00')) digits = digits.slice(2);

  if (digits.startsWith('910') && digits.length === 13) {
    digits = `91${digits.slice(3)}`;
  } else if (!hasInternationalPrefix) {
    if (digits.length === 10) {
      digits = `91${digits}`;
    } else if (digits.length === 11 && digits.startsWith('0')) {
      digits = `91${digits.slice(1)}`;
    } else if (digits.length === 13 && digits.startsWith('091')) {
      digits = digits.slice(1);
    }
  }

  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}
