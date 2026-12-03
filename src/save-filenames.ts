import { folderDatabase } from "./external-folder";
import type { PcSavePlan } from "./pc-save-import";
import { pcOriginalPaths } from "./pc-save-export";
import type { Archive, Profile } from "./model";

// DOS paths identify files. Keep the spelling explicitly supplied at import for future downloads.
const namesKey = (id: string) => ["import-spelling", id];
export async function rememberImportedNames(
  plan: PcSavePlan,
  selected: string[],
) {
  const db = await folderDatabase(),
    tx = db.transaction("mirrors", "readwrite");
  const key = namesKey(plan.profile.id),
    names = (await tx.store.get(key)) ?? {};
  for (const row of plan.rows) {
    if (!selected.includes(row.path)) continue;
    if (row.action === "delete") delete names[row.path];
    else if (row.input) {
      const tail = row.path.slice(plan.root.length);
      const spelling = row.input
        .replaceAll("\\", "/")
        .split("/")
        .slice(-tail.split("/").length)
        .join("/");
      if (spelling.toUpperCase() === tail) names[row.path] = spelling;
    }
  }
  await tx.store.put(names, key);
  await tx.done;
}
export async function exportNames(p: Profile, archives: Archive[]) {
  const source = pcOriginalPaths(p, archives);
  try {
    return {
      ...source,
      ...(await (await folderDatabase()).get("mirrors", namesKey(p.id))),
    };
  } catch {
    return source;
  }
}
