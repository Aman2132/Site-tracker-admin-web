/** Dry-run by default. Run with Node's --env-file=.env.local and --experimental-strip-types; add --apply to write. */
import { cert, deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n');
if (!projectId || !clientEmail || !privateKey) throw new Error('Configure the dashboard Firebase Admin environment first.');
const app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
const db = getFirestore(app);
const apply = process.argv.includes('--apply');
let cursor: string | undefined;
let found = 0;
let created = 0;
let unavailable = 0;
let conflicts = 0;
try {
  for (;;) {
    const base = db.collection('inventoryUsage').orderBy(FieldPath.documentId()).limit(200);
    const page = await (cursor ? base.startAfter(cursor) : base).get();
    if (page.empty) break;
    for (const usage of page.docs) {
      const data = usage.data();
      if (typeof data.siteId !== 'string' || !Array.isArray(data.proofPhotoIds)) continue;
      for (const id of new Set(data.proofPhotoIds)) {
        if (typeof id !== 'string' || !id || id.includes('/')) continue;
        const [photo, link] = await db.getAll(db.doc(`photos/${id}`), db.doc(`inventoryPhotoLinks/${id}`));
        if (!photo.exists || photo.data()?.siteId !== data.siteId || photo.data()?.mediaType === 'video') { unavailable++; continue; }
        if (link.exists) { if (link.data()?.siteId !== data.siteId) conflicts++; continue; }
        found++;
        if (apply) {
          try { await link.ref.create({ siteId: data.siteId, usageId: usage.id }); created++; }
          catch (error) { if (!(error instanceof Error && 'code' in error && error.code === 6)) throw error; }
        }
      }
    }
    cursor = page.docs.at(-1)!.id;
  }
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', projectId, eligibleReferences: found, created, unavailable, conflicts }));
} catch {
  console.error('Photo-link backfill failed. Check server credentials and connectivity, then retry; existing links are preserved.');
  process.exitCode = 1;
} finally { await deleteApp(app); }
