// WhatsApp support: the same number as Selection Lab. The message says which app
// and account it is about, because that number also serves Selection Lab students.
import * as Linking from 'expo-linking';
import { currentVersionName } from './appConfig';
import { getPlanState } from './membership';

export async function openSupport(email: string | null): Promise<void> {
  const text = `GST Billing app support\nAccount: ${email || '-'}\nApp version: ${currentVersionName()}\n\n`;
  await Linking.openURL(`https://wa.me/${getPlanState().config.support_whatsapp}?text=${encodeURIComponent(text)}`);
}
