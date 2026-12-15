// 插件 manifest 校验（契约 plugin-protocol-v0.md）

import { z } from 'zod';
import type { PluginManifest } from '@contracts/types';

const permissionEnum = z.enum([
  'task:read',
  'task:write',
  'semester:read',
  'course:read',
  'stats:read',
  'settings:write',
]);

export const pluginManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+(-[\w.]+)?$/, 'version 需为 semver'),
  apiVersion: z.literal('0.1'),
  icon: z.string().optional(),
  entry: z.string().min(1),
  defaultSize: z.object({ w: z.number().positive(), h: z.number().positive() }).optional(),
  configSchema: z.unknown().optional(),
  permissions: z.array(permissionEnum),
  networkAllowed: z.literal(false).optional(),
  author: z.string().optional(),
});

export function validateManifest(raw: unknown):
  | { ok: true; manifest: PluginManifest }
  | { ok: false; reason: string } {
  const r = pluginManifestSchema.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    return { ok: false, reason: `manifest 校验失败：${first.path.join('.')} ${first.message}` };
  }
  return { ok: true, manifest: r.data as PluginManifest };
}
