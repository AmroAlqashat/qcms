import { toLatinDigits } from './latin-digits';

// + then the country code and the number. A Jordanian one must be a mobile.
export const PHONE = /^\+(9627\d{8}|(?!962)[1-9]\d{7,14})$/;
export const PHONE_EXAMPLE = '+962791234567';
// The marks keep the + on the left inside Arabic text.
export const PHONE_HINT = `اكتب رمز الدولة ثم الرقم بدون الصفر الأول. مثال: \u200e${PHONE_EXAMPLE}\u200e`;
export const PHONE_ERROR = `رقم الهاتف غير صحيح. مثال: \u200e${PHONE_EXAMPLE}\u200e`;

// Copied numbers often carry spaces, dashes and hidden direction marks.
function phoneText(value: string) {
  return toLatinDigits(value)
    .replace(/[\s()\-\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/^00/, '+');
}

export function cleanPhone(value: string) {
  return phoneText(value)
    .replace(/^07(?=\d{8}$)/, '+9627')
    .replace(/^962(?=7\d{8}$)/, '+962')
    .replace(/^\+9620/, '+962');
}

// People still search for 079..., even for the first digits only.
export function phoneSearch(value: string) {
  return phoneText(value).replace(/^07/, '+9627');
}
