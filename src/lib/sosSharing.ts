export interface SosShareInput {
  userName: string;
  emergencyType: string;
  details: string;
  createdAt: string;
  latitude: number | null;
  longitude: number | null;
  labels: {
    title: string;
    name: string;
    emergency: string;
    details: string;
    dateTime: string;
    location: string;
    maps: string;
    unavailable: string;
  };
}

export interface ShareContact {
  id: string;
  contact_name: string;
  phone: string;
}

export function buildSosShareMessage(input: SosShareInput): string {
  const hasCoordinates =
    input.latitude !== null &&
    input.longitude !== null &&
    Number.isFinite(input.latitude) &&
    Number.isFinite(input.longitude);
  const coordinates = hasCoordinates
    ? `${input.latitude}, ${input.longitude}`
    : input.labels.unavailable;
  const mapsLink = hasCoordinates
    ? `https://maps.google.com/?q=${input.latitude},${input.longitude}`
    : input.labels.unavailable;
  return [
    input.labels.title,
    `${input.labels.name}: ${input.userName}`,
    `${input.labels.emergency}: ${input.emergencyType}`,
    `${input.labels.details}: ${input.details}`,
    `${input.labels.dateTime}: ${new Date(input.createdAt).toLocaleString()}`,
    `${input.labels.location}: ${coordinates}`,
    `${input.labels.maps}: ${mapsLink}`,
  ].join('\n');
}

export function selectShareContacts(
  contacts: ShareContact[],
  selectedIds: string[],
): ShareContact[] {
  const selected = new Set(selectedIds);
  return contacts.filter(
    (contact) =>
      selected.has(contact.id) && contact.phone.replace(/\D/g, '') !== '112',
  );
}

export function buildMultiContactShareLinks(
  contacts: ShareContact[],
  message: string,
): {smsUrl: string; whatsappUrl: string} {
  const encodedMessage = encodeURIComponent(message);
  const phoneList = contacts
    .map((contact) => contact.phone.replace(/[^\d+]/g, ''))
    .join(',');
  const whatsappPath =
    contacts.length === 1
      ? contacts[0].phone.replace(/\D/g, '')
      : '';
  return {
    smsUrl: `sms:${phoneList}?body=${encodedMessage}`,
    whatsappUrl: `https://wa.me/${whatsappPath}?text=${encodedMessage}`,
  };
}
