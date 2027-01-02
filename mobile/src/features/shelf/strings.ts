// Interface text the shelf needs that the web app's string tables (lib/i18n) don't have, in Chinese: t() here looks
// in this table first, then lib/i18n's. (Kept with the shelf so its words don't touch the shared tables.)
import { getLang, t as base } from '../../lib/i18n';

const ZH: Record<string, string> = {
  'Back to the book': '返回书中',
  'Characters': '文字',
  'Simplified': '简体',
  'Traditional': '繁体',
  'as in the book': '原书',
  "Couldn't get the character tables. Check your connection and try again.": '无法取得简繁对照表，请检查网络后重试。',
  'Swipe, or tap near a side': '左右滑动，或点按左右边缘',
  'Next or previous page': '下一页或上一页',
  'Double-tap': '双击',
  'Enlarge the page (again: 2.5×, then the whole page)': '放大页面（再双击：2.5 倍，然后整页）',
  'Enlarged: tap near a side': '放大时：点按左右边缘',
  'The next or previous part of the page': '页面的下一部分或上一部分',
  'Select text; drag the handles for more': '选择文字；拖动两端选择更多',
  'Select from here': '从这里开始选择',
  'Tap a word': '点按一个词',
  'Select it; tap another to select more': '选中它；再点另一个词选择更多',
  'Select text, or select up to it': '选择文字，或选到这里',
  'Swipe sideways, or tap near a side': '左右滑动，或点按左右边缘',
  '‹ Previous / Next ›': '‹ 上一章 / 下一章 ›',
  'On this device only (over 100 MB)': '只在这台设备上（超过 100 MB）',
  'over 100 MB, so it stays on this device only': '超过 100 MB，只保存在这台设备上',
  "couldn't be kept on this device": '无法保存在这台设备上',
  'On this device only': '只在这台设备上',
  'Saving…': '保存中…',
  'Added to your Bibles': '已添加到我的圣经',
  'Add a Bible from an EPUB you own. The app reads its books, chapters and verses and shows you what it found first.':
    '从你拥有的 EPUB 添加圣经。应用会读出其中的书卷、章和节，先给你看找到的内容。',
  'Note from': '笔记来自',
  "Couldn't load your shelf. Try again when connected.": '无法载入书架，请联网后再试。',
};

export function t(s: string) {
  return getLang() === 'zh' && ZH[s] ? ZH[s] : base(s);
}
