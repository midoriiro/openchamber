import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  CODE_INTELLIGENCE_PATH, isCodePositionInText, readCodeDefinitionResult,
  requestedGuestCapabilities, serviceProvides,
  type CodeDefinitionRequest, type CodeDefinitionResult,
} from '@openchamber/sdk';

import { readEnterprisePolicy } from '../enterprise-mode.js';
import type { InstalledGuest } from './catalog.js';
import { resolveGuestFilePath, resolveGuestFolders } from './files.js';
import { proxyGuestServiceRequest } from './service.js';

const TARGET_BYTES_MAX = 2_000_000;

export class CodeIntelligenceError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const inDirectory = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

const allowedDirectory = async (directory: string, folders: readonly string[]): Promise<boolean> => {
  if (!folders.length) return true;
  const resolved = resolveGuestFolders(folders, os.homedir());
  if (!resolved) return false;
  const canonical = await Promise.all(resolved.map((folder) => fs.realpath(folder).catch(() => null)));
  return canonical.some((folder) => folder !== null && inDirectory(folder, directory));
};

const projectFile = async (directory: string, relative: string): Promise<string> => {
  const resolved = await resolveGuestFilePath({ path: relative, projectDirectory: directory, homeDir: os.homedir() });
  if (!resolved.ok || resolved.scope !== 'project') throw new CodeIntelligenceError('Definition path leaves the project.', 400);
  const stat = await fs.stat(resolved.absolute).catch(() => null);
  if (!stat?.isFile()) throw new CodeIntelligenceError('Definition file is unavailable.', 404);
  return resolved.absolute;
};

export const requestCodeDefinition = async (
  guest: InstalledGuest, directory: string, request: CodeDefinitionRequest, persistPath: string,
): Promise<CodeDefinitionResult> => {
  if (readEnterprisePolicy().enterpriseMode) throw new CodeIntelligenceError('Code intelligence is unavailable in enterprise mode.', 403);
  const service = guest.service;
  if (!service || !serviceProvides(service, 'code-intelligence') || guest.enabled === false
    || !requestedGuestCapabilities(guest).every((capability) => guest.capabilityGrants.includes(capability))) {
    throw new CodeIntelligenceError('Code intelligence provider is not active and approved.', 403);
  }
  const canonicalDirectory = await fs.realpath(directory);
  if (!(await allowedDirectory(canonicalDirectory, guest.folders ?? []))) {
    throw new CodeIntelligenceError('Provider is not enabled for this directory.', 403);
  }
  const source = await projectFile(canonicalDirectory, request.document.path);
  const response = await proxyGuestServiceRequest({
    guestId: guest.id, guestName: guest.name, packageRoot: guest.packageRoot, service,
    granted: guest.capabilityGrants, persistPath, method: 'POST', path: CODE_INTELLIGENCE_PATH,
    body: JSON.stringify({ ...request, directory: canonicalDirectory }),
    timeoutMs: 15_000, responseMax: 64_000, idleStopMs: 5 * 60_000,
  });
  if (response.status !== 200) throw new CodeIntelligenceError('Code intelligence provider failed.', 502);
  let result: CodeDefinitionResult | null = null;
  try { result = readCodeDefinitionResult(JSON.parse(response.body)); } catch { /* malformed provider response */ }
  if (!result || result.requestId !== request.requestId) {
    throw new CodeIntelligenceError('Invalid code intelligence response.', 502);
  }
  if (!result.ok) return result;
  for (const location of result.data.locations) {
    const target = await projectFile(canonicalDirectory, location.path);
    let text = request.document.text;
    if (target !== source) {
      if ((await fs.stat(target)).size > TARGET_BYTES_MAX) throw new CodeIntelligenceError('Definition target is too large.', 400);
      text = await fs.readFile(target, 'utf8');
    }
    if (!isCodePositionInText(location.range.start, text) || !isCodePositionInText(location.range.end, text)) {
      throw new CodeIntelligenceError('Definition position is no longer valid.', 409);
    }
  }
  return result;
};
