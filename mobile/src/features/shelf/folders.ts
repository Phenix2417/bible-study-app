// Folders on the shelf: a book is in one, or on the shelf itself (as app.js newFolder / setBookFolder / renameFolder /
// deleteFolder). Deleting a folder puts its books back on the shelf; none are deleted.
import { t } from '../../lib/i18n';
import { getShelf, patchBook, setFolders, type Ctx, type Folder, type ShelfBook } from './store';
import { askText, confirmSheet, toast } from './ui';

export async function newFolder(ctx: Ctx): Promise<Folder | null> {
  const name = await askText('New folder', '', 'Create');
  if (!name) return null;
  try {
    const { folder } = await ctx.api<{ folder: Folder }>('POST', '/api/library-folders', { name });
    setFolders([...getShelf().folders, folder]);
    return folder;
  } catch (e: any) {
    toast(e.message);
    return null;
  }
}
export async function setBookFolder(ctx: Ctx, b: ShelfBook, id: string | null) {
  try {
    await ctx.api('PUT', `/api/library/${b.id}`, { folder: id });
    patchBook(b.id, { folderId: id });
    toast(id ? `${t('Moved to')} ${getShelf().folders.find((f) => f.id === id)?.name || ''}` : t('Moved to the shelf'));
  } catch (e: any) {
    toast(e.message);
  }
}
export async function renameFolder(ctx: Ctx, f: Folder) {
  const name = await askText('Rename folder', f.name, 'Save');
  if (!name || name === f.name) return;
  try {
    const { folder } = await ctx.api<{ folder: Folder }>('PUT', `/api/library-folders/${f.id}`, { name });
    setFolders(getShelf().folders.map((x) => (x.id === f.id ? folder : x)));
  } catch (e: any) {
    toast(e.message);
  }
}
export async function deleteFolder(ctx: Ctx, f: Folder): Promise<boolean> {
  if (!(await confirmSheet({ title: t('Delete this folder?'), message: t('Its books go back on the shelf; none are deleted.') }))) return false;
  try {
    await ctx.api('DELETE', `/api/library-folders/${f.id}`);
    for (const b of getShelf().books || []) if (b.folderId === f.id) { patchBook(b.id, { folderId: null }); if (b.local) ctx.api('PUT', `/api/library/${b.id}`, { folder: null }).catch(() => {}); }
    setFolders(getShelf().folders.filter((x) => x.id !== f.id));
    return true;
  } catch (e: any) {
    toast(e.message);
    return false;
  }
}
