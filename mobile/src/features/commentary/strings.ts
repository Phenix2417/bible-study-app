// Interface text this page needs that the web app's string tables (lib/i18n) don't have: t(), then these.
import { getLang, t } from '../../lib/i18n';

const ZH: Record<string, string> = {
  'Edit list': '编辑列表',
  'Add a commentary': '添加注释', // (Edit list's button to the shelf's Add a commentary)
  'Your list is empty.': '注释列表是空的。',
  "This commentary is read from a book on your shelf, which this app can't open yet. Read it in the web app.":
    '这本注释是从书架上的书读取的，本应用还不能打开它，请在网页版中阅读。',
};

export function tc(s: string) {
  return getLang() === 'zh' && ZH[s] ? ZH[s] : t(s);
}
