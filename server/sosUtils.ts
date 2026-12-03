export function normalizeIndianPhone(phone: string): string {
  const value = phone.trim();
  if (/^\+\d{8,15}$/.test(value.replace(/[\s()-]/g, ''))) {
    return value.replace(/[\s()-]/g, '');
  }

  const digits = value.replace(/\D/g, '');
  if (/^\d{10}$/.test(digits)) {
    return `+91${digits}`;
  }
  if (/^0\d{10}$/.test(digits)) {
    return `+91${digits.slice(1)}`;
  }
  if (/^91\d{10}$/.test(digits)) {
    return `+${digits}`;
  }

  throw new Error('Contact phone number must be a valid Indian or E.164 number.');
}

