import type { Locale } from './index';

/**
 * The texts that only the privacy centre shows. `@authowl/react` loads
 * those screens on demand, and these texts with them (AO-543). In
 * `@authowl/core/i18n` they are part of the one catalog.
 */
const en = {
  'privacy.signedOut': 'Sign in to manage your privacy.',
  'privacy.off': 'Off',
  'privacy.choices.title': 'Your choices',
  'privacy.choices.description': 'Optional uses stay off unless you choose to allow them. Turning one off records your withdrawal immediately.',
  'privacy.choices.empty': 'This app has no optional consent-based uses.',
  'privacy.rights.title': 'Your data rights',
  'privacy.rights.description': 'Send a verified request directly to the organization responsible for this app.',
  'privacy.rights.unavailable': 'This app is not accepting data rights requests yet.',
  'privacy.right.access': 'Get a copy of my data',
  'privacy.right.correction': 'Correct my data',
  'privacy.right.portability': 'Export my data',
  'privacy.right.erasure': 'Delete my data',
  'privacy.right.restriction': 'Restrict processing',
  'privacy.right.objection': 'Object to processing',
  'privacy.right.consentWithdrawal': 'Withdraw all consent',
  'privacy.requests.title': 'Request history',
  'privacy.requests.description': 'Track every privacy request from receipt through completion.',
  'privacy.requests.empty': 'You have not submitted a privacy request yet.',
  'privacy.notices.title': 'Privacy notices',
  'privacy.notices.description': 'Read the current information about how this app handles personal data.',
  'privacy.state.identityPending': 'Identity check',
  'privacy.state.received': 'Received',
  'privacy.state.inProgress': 'In progress',
  'privacy.state.restricted': 'Restricted',
  'privacy.state.completed': 'Completed',
  'privacy.state.denied': 'Denied',
  'privacy.state.withdrawn': 'Withdrawn',
  'privacy.error.load': 'Could not load your privacy center.',
  'privacy.error.save': 'Could not save your privacy choice.',
  'privacy.error.request': 'Could not submit your privacy request.',
  'privacy.error.unavailable': 'This privacy choice is missing its current notice. Contact the app owner.',
};

export type PrivacyMessageKey = keyof typeof en;

const ar: Record<PrivacyMessageKey, string> = {
  'privacy.signedOut': 'سجّل الدخول لإدارة خصوصيتك.',
  'privacy.off': 'متوقف',
  'privacy.choices.title': 'اختياراتك',
  'privacy.choices.description': 'تظل الاستخدامات الاختيارية متوقفة ما لم تسمح بها. إيقاف أي استخدام يسجّل سحب موافقتك فورًا.',
  'privacy.choices.empty': 'لا توجد في هذا التطبيق استخدامات اختيارية تعتمد على الموافقة.',
  'privacy.rights.title': 'حقوقك في بياناتك',
  'privacy.rights.description': 'أرسل طلبًا موثّقًا مباشرة إلى الجهة المسؤولة عن هذا التطبيق.',
  'privacy.rights.unavailable': 'لا يستقبل هذا التطبيق طلبات حقوق البيانات بعد.',
  'privacy.right.access': 'الحصول على نسخة من بياناتي',
  'privacy.right.correction': 'تصحيح بياناتي',
  'privacy.right.portability': 'تصدير بياناتي',
  'privacy.right.erasure': 'حذف بياناتي',
  'privacy.right.restriction': 'تقييد المعالجة',
  'privacy.right.objection': 'الاعتراض على المعالجة',
  'privacy.right.consentWithdrawal': 'سحب جميع الموافقات',
  'privacy.requests.title': 'سجل الطلبات',
  'privacy.requests.description': 'تابع كل طلب خصوصية منذ استلامه وحتى اكتماله.',
  'privacy.requests.empty': 'لم ترسل أي طلب خصوصية حتى الآن.',
  'privacy.notices.title': 'إشعارات الخصوصية',
  'privacy.notices.description': 'اطّلع على المعلومات الحالية حول كيفية تعامل هذا التطبيق مع البيانات الشخصية.',
  'privacy.state.identityPending': 'التحقق من الهوية',
  'privacy.state.received': 'تم الاستلام',
  'privacy.state.inProgress': 'قيد التنفيذ',
  'privacy.state.restricted': 'مقيّد',
  'privacy.state.completed': 'مكتمل',
  'privacy.state.denied': 'مرفوض',
  'privacy.state.withdrawn': 'مسحوب',
  'privacy.error.load': 'تعذر تحميل مركز الخصوصية.',
  'privacy.error.save': 'تعذر حفظ اختيار الخصوصية.',
  'privacy.error.request': 'تعذر إرسال طلب الخصوصية.',
  'privacy.error.unavailable': 'لا يوجد إشعار حالي مرتبط بهذا الاختيار. تواصل مع مالك التطبيق.',
};

export const privacyCatalogs: Record<Locale, Record<PrivacyMessageKey, string>> = { en, ar };
