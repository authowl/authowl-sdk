import type { Locale } from './index';

/**
 * The texts that only the change of email by code shows. They are part of the
 * one message catalog, in a module of their own because `@authowl/react` loads
 * that form on demand and its texts with it: every key in `en.ts` and `ar.ts`
 * ships in the first load of every sign-in page. The Dart catalog has them
 * merged with the rest.
 */
const en = {
  'emailChange.noAccess':
    "No access to this address? Contact this app's support.",
  'emailChange.noCode':
    'No code? Check spam and the spelling. An address that another account uses gets no code.',
  'emailChange.askedAgain':
    'Asked again. If a code can be sent to this address, it is on its way.',
  'emailChange.otherDevices':
    'Once the change is done, you are signed out on your other devices.',
  'emailChange.done':
    'Your email is now {email}. You are signed out on your other devices.',
  'serverError.EMAIL_MANAGED_BY_COMPANY':
    'Your company manages your email address, so you cannot change it here.',
  'serverError.EMAIL_CHANGE_PROOF_REQUIRED':
    'This change can no longer be finished. Sign in again, then start the change again.',
  'serverError.EMAIL_IS_THE_SAME':
    'This is already your email address.',
};

export type EmailChangeMessageKey = keyof typeof en;

const ar: Record<EmailChangeMessageKey, string> = {
  'emailChange.noAccess':
    'لا يمكنك الوصول إلى هذا العنوان؟ تواصل مع فريق دعم هذا التطبيق.',
  'emailChange.noCode':
    'لم يصلك رمز؟ تحقق من مجلد الرسائل غير المرغوب فيها ومن كتابة العنوان. العنوان المستخدم في حساب آخر لا يصله رمز.',
  'emailChange.askedAgain':
    'تم الطلب مجددًا. إذا أمكن إرسال رمز إلى هذا العنوان، فسيصلك قريبًا.',
  'emailChange.otherDevices':
    'عند اكتمال التغيير، سيتم تسجيل خروجك من أجهزتك الأخرى.',
  'emailChange.done':
    'بريدك الإلكتروني الآن هو {email}. تم تسجيل خروجك من أجهزتك الأخرى.',
  'serverError.EMAIL_MANAGED_BY_COMPANY':
    'شركتك تدير بريدك الإلكتروني، لذلك لا يمكنك تغييره هنا.',
  'serverError.EMAIL_CHANGE_PROOF_REQUIRED':
    'لم يعد بالإمكان إكمال هذا التغيير. سجّل الدخول مرة أخرى، ثم ابدأ التغيير من جديد.',
  'serverError.EMAIL_IS_THE_SAME':
    'هذا هو بريدك الإلكتروني الحالي بالفعل.',
};

export const emailChangeCatalogs: Record<Locale, Record<EmailChangeMessageKey, string>> = { en, ar };
