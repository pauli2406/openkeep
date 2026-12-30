import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { promises as fs } from "node:fs";

import {
  DESKTOP_STORAGE_VERSION,
  type ArchiveCredentials,
  type ArchiveProfile,
  type ArchiveProfileInput,
  type ArchiveProfileWithCredentials,
  type CredentialCipher,
  type DesktopStorageSnapshot,
  type SignedOutProfile,
  type StorageFileSystem,
  type StoredDesktopStateV1,
} from "./types";
import { SecureStorageUnavailableError } from "./safe-storage-cipher";

const FILE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class DesktopStorageError extends Error {
  constructor(
    message = "Desktop credential storage could not be read safely.",
  ) {
    super(message);
    this.name = "DesktopStorageError";
  }
}

export class DesktopCredentialError extends Error {
  constructor(
    message = "Stored desktop credentials could not be read safely.",
  ) {
    super(message);
    this.name = "DesktopCredentialError";
  }
}

export interface ProfileStorageOptions {
  filePath: string;
  cipher: CredentialCipher;
  fileSystem?: StorageFileSystem;
  createId?: () => string;
  now?: () => Date;
}

const nodeFileSystem: StorageFileSystem = {
  mkdir: (path, options) => fs.mkdir(path, options),
  readFile: (path, encoding) => fs.readFile(path, encoding),
  writeFile: (path, data, options) => fs.writeFile(path, data, options),
  rename: (from, to) => fs.rename(from, to),
  unlink: (path) => fs.unlink(path),
};

function emptyState(): StoredDesktopStateV1 {
  return {
    version: DESKTOP_STORAGE_VERSION,
    lastActiveProfileId: null,
    profiles: {},
    credentialBlobs: {},
    signedOutProfiles: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFileNotFound(error: unknown): boolean {
  return isRecord(error) && error.code === "ENOENT";
}

function isValidTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

function isSafeArchiveUrl(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}

function normalizeArchiveUrl(value: unknown): string {
  if (!isSafeArchiveUrl(value)) {
    throw new DesktopStorageError("Archive URL is invalid.");
  }

  const url = new URL(value.trim());
  if (url.search || url.hash) {
    throw new DesktopStorageError("Archive URL is invalid.");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString().replace(/\/$/, "");
}

function assertValidProfileId(profileId: string): void {
  if (!UUID_PATTERN.test(profileId)) {
    throw new DesktopStorageError("Archive profile identifier is invalid.");
  }
}

function parseProfile(value: unknown, expectedId: string): ArchiveProfile {
  if (!isRecord(value)) {
    throw new DesktopStorageError();
  }

  const { id, archiveUrl, label, allowInsecureHttp, createdAt, updatedAt } =
    value;
  if (
    typeof id !== "string" ||
    id !== expectedId ||
    !UUID_PATTERN.test(id) ||
    !isSafeArchiveUrl(archiveUrl) ||
    (label !== undefined && typeof label !== "string") ||
    (allowInsecureHttp !== undefined &&
      typeof allowInsecureHttp !== "boolean") ||
    !isValidTimestamp(createdAt) ||
    !isValidTimestamp(updatedAt)
  ) {
    throw new DesktopStorageError();
  }

  return {
    id,
    archiveUrl,
    ...(label === undefined ? {} : { label }),
    allowInsecureHttp: allowInsecureHttp ?? false,
    createdAt,
    updatedAt,
  };
}

function parseSignedOutProfiles(value: unknown): Record<string, SignedOutProfile> {
  const parsed: Record<string, SignedOutProfile> = {};
  if (!isRecord(value)) return parsed;
  for (const [id, entry] of Object.entries(value)) {
    if (
      UUID_PATTERN.test(id) &&
      isRecord(entry) &&
      isSafeArchiveUrl(entry.archiveUrl) &&
      typeof entry.userId === "string"
    ) {
      parsed[id] = { archiveUrl: entry.archiveUrl, userId: entry.userId };
    }
  }
  return parsed;
}

function parseState(serialized: string): StoredDesktopStateV1 {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new DesktopStorageError();
  }

  if (!isRecord(value) || value.version !== DESKTOP_STORAGE_VERSION) {
    throw new DesktopStorageError();
  }

  const { lastActiveProfileId, profiles, credentialBlobs } = value;
  if (
    (lastActiveProfileId !== null && typeof lastActiveProfileId !== "string") ||
    !isRecord(profiles) ||
    !isRecord(credentialBlobs)
  ) {
    throw new DesktopStorageError();
  }

  const parsedProfiles: Record<string, ArchiveProfile> = {};
  const profileIds = Object.keys(profiles);
  const blobIds = Object.keys(credentialBlobs);

  for (const id of profileIds) {
    parsedProfiles[id] = parseProfile(profiles[id], id);
  }

  if (
    profileIds.length !== blobIds.length ||
    profileIds.some(
      (id) =>
        typeof credentialBlobs[id] !== "string" ||
        credentialBlobs[id].length === 0,
    ) ||
    blobIds.some((id) => !(id in parsedProfiles)) ||
    (lastActiveProfileId !== null && !(lastActiveProfileId in parsedProfiles))
  ) {
    throw new DesktopStorageError();
  }

  return {
    version: DESKTOP_STORAGE_VERSION,
    lastActiveProfileId,
    profiles: parsedProfiles,
    credentialBlobs: credentialBlobs as Record<string, string>,
    signedOutProfiles: parseSignedOutProfiles(value.signedOutProfiles),
  };
}

function normalizeCredentials(
  credentials: ArchiveCredentials,
): ArchiveCredentials {
  const hasClientId =
    typeof credentials.cfAccessClientId === "string" &&
    credentials.cfAccessClientId.length > 0;
  const hasClientSecret =
    typeof credentials.cfAccessClientSecret === "string" &&
    credentials.cfAccessClientSecret.length > 0;

  if (
    typeof credentials.apiToken !== "string" ||
    credentials.apiToken.length === 0 ||
    hasClientId !== hasClientSecret
  ) {
    throw new DesktopCredentialError("Desktop credentials are incomplete.");
  }

  return {
    apiToken: credentials.apiToken,
    ...(hasClientId
      ? {
          cfAccessClientId: credentials.cfAccessClientId,
          cfAccessClientSecret: credentials.cfAccessClientSecret,
        }
      : {}),
  };
}

function parseCredentials(serialized: string): ArchiveCredentials {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new DesktopCredentialError();
  }

  if (
    !isRecord(value) ||
    (value.cfAccessClientId !== undefined &&
      typeof value.cfAccessClientId !== "string") ||
    (value.cfAccessClientSecret !== undefined &&
      typeof value.cfAccessClientSecret !== "string")
  ) {
    throw new DesktopCredentialError();
  }

  try {
    return normalizeCredentials({
      apiToken: value.apiToken as string,
      cfAccessClientId: value.cfAccessClientId as string | undefined,
      cfAccessClientSecret: value.cfAccessClientSecret as string | undefined,
    });
  } catch {
    throw new DesktopCredentialError();
  }
}

export class ProfileStorage {
  readonly #filePath: string;
  readonly #cipher: CredentialCipher;
  readonly #fileSystem: StorageFileSystem;
  readonly #createId: () => string;
  readonly #now: () => Date;

  constructor(options: ProfileStorageOptions) {
    this.#filePath = options.filePath;
    this.#cipher = options.cipher;
    this.#fileSystem = options.fileSystem ?? nodeFileSystem;
    this.#createId = options.createId ?? randomUUID;
    this.#now = options.now ?? (() => new Date());
  }

  async assertSecureStorageAvailable(): Promise<void> {
    await this.#cipher.assertAvailable?.();
  }

  async snapshot(): Promise<DesktopStorageSnapshot> {
    const state = await this.#readState();
    return {
      lastActiveProfileId: state.lastActiveProfileId,
      profiles: Object.values(state.profiles),
    };
  }

  async loadProfile(
    profileId: string,
  ): Promise<ArchiveProfileWithCredentials | null> {
    assertValidProfileId(profileId);
    const state = await this.#readState();
    const profile = state.profiles[profileId];
    if (profile === undefined) {
      return null;
    }

    const credentials = await this.#decryptCredentials(state, profileId);
    if (credentials === null) {
      throw new DesktopCredentialError();
    }

    return { profile, credentials };
  }

  async #decryptCredentials(
    state: StoredDesktopStateV1,
    profileId: string,
  ): Promise<ArchiveCredentials | null> {
    const blob = state.credentialBlobs[profileId];
    if (blob === undefined) {
      return null;
    }

    try {
      const encrypted = Buffer.from(blob, "base64");
      if (encrypted.length === 0 || encrypted.toString("base64") !== blob) {
        throw new DesktopCredentialError();
      }
      const plaintext = await this.#cipher.decrypt(encrypted);
      return parseCredentials(plaintext);
    } catch (error) {
      if (error instanceof DesktopCredentialError) {
        throw error;
      }
      if (error instanceof SecureStorageUnavailableError) {
        throw error;
      }
      throw new DesktopCredentialError();
    }
  }

  async saveProfile(
    input: ArchiveProfileInput,
    credentials: ArchiveCredentials,
  ): Promise<ArchiveProfile> {
    const archiveUrl = normalizeArchiveUrl(input.archiveUrl);
    if (input.label !== undefined && typeof input.label !== "string") {
      throw new DesktopStorageError("Archive profile metadata is invalid.");
    }
    if (
      input.allowInsecureHttp !== undefined &&
      typeof input.allowInsecureHttp !== "boolean"
    ) {
      throw new DesktopStorageError("Archive profile metadata is invalid.");
    }

    const normalizedCredentials = normalizeCredentials(credentials);
    const state = await this.#readState();
    const id = input.id ?? this.#createId();
    assertValidProfileId(id);
    if (input.id === undefined && id in state.profiles) {
      throw new DesktopStorageError(
        "Archive profile identifier already exists.",
      );
    }

    const existing = state.profiles[id];
    const label = input.label ?? existing?.label;
    const timestamp = this.#now().toISOString();
    const profile: ArchiveProfile = {
      id,
      archiveUrl,
      ...(label === undefined ? {} : { label }),
      allowInsecureHttp:
        input.allowInsecureHttp ?? existing?.allowInsecureHttp ?? false,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };

    let encrypted: Uint8Array;
    try {
      encrypted = await this.#cipher.encrypt(
        JSON.stringify(normalizedCredentials),
      );
    } catch (error) {
      if (error instanceof SecureStorageUnavailableError) {
        throw error;
      }
      throw new DesktopCredentialError(
        "Desktop credentials could not be encrypted securely.",
      );
    }
    if (encrypted.length === 0) {
      throw new DesktopCredentialError(
        "Desktop credentials could not be encrypted securely.",
      );
    }

    state.profiles[id] = profile;
    state.credentialBlobs[id] = Buffer.from(encrypted).toString("base64");
    delete state.signedOutProfiles[id];
    state.lastActiveProfileId = id;
    await this.#writeState(state);

    return profile;
  }

  async setActiveProfile(profileId: string): Promise<void> {
    await this.setLastActiveProfile(profileId);
  }

  async setLastActiveProfile(profileId: string | null): Promise<void> {
    if (profileId !== null) {
      assertValidProfileId(profileId);
    }
    const state = await this.#readState();
    if (state.lastActiveProfileId === profileId) {
      return;
    }
    if (profileId === null) {
      state.lastActiveProfileId = null;
      await this.#writeState(state);
      return;
    }

    if (!(profileId in state.profiles)) {
      throw new DesktopStorageError("Archive profile was not found.");
    }
    state.lastActiveProfileId = profileId;
    await this.#writeState(state);
  }

  async renameProfile(
    profileId: string,
    label: string | undefined,
  ): Promise<ArchiveProfile> {
    assertValidProfileId(profileId);
    if (label !== undefined && typeof label !== "string") {
      throw new DesktopStorageError("Archive profile metadata is invalid.");
    }

    const state = await this.#readState();
    const existing = state.profiles[profileId];
    if (existing === undefined) {
      throw new DesktopStorageError("Archive profile was not found.");
    }

    const profile: ArchiveProfile = {
      ...existing,
      updatedAt: this.#now().toISOString(),
    };
    if (label === undefined) {
      delete profile.label;
    } else {
      profile.label = label;
    }
    state.profiles[profileId] = profile;
    await this.#writeState(state);
    return profile;
  }

  async deleteProfile(profileId: string): Promise<void> {
    assertValidProfileId(profileId);
    const state = await this.#readState();
    if (!(profileId in state.profiles)) {
      return;
    }
    await this.#dropProfile(state, profileId);
  }

  /** Deletes the credentials but remembers the ID for the next sign-in. */
  async signOutProfile(profileId: string, userId: string): Promise<void> {
    assertValidProfileId(profileId);
    const state = await this.#readState();
    const profile = state.profiles[profileId];
    if (profile === undefined) {
      return;
    }
    state.signedOutProfiles[profileId] = { archiveUrl: profile.archiveUrl, userId };
    await this.#dropProfile(state, profileId);
  }

  /** The most recently signed-out profile of this user on this server. */
  async findSignedOutProfile(
    archiveUrl: string,
    userId: string,
  ): Promise<string | null> {
    const normalizedUrl = normalizeArchiveUrl(archiveUrl);
    const { signedOutProfiles } = await this.#readState();
    const matches = Object.entries(signedOutProfiles).filter(
      ([, entry]) => entry.archiveUrl === normalizedUrl && entry.userId === userId,
    );
    return matches.at(-1)?.[0] ?? null;
  }

  async #dropProfile(state: StoredDesktopStateV1, profileId: string): Promise<void> {
    delete state.profiles[profileId];
    delete state.credentialBlobs[profileId];
    if (state.lastActiveProfileId === profileId) {
      state.lastActiveProfileId = null;
    }

    if (
      Object.keys(state.profiles).length === 0 &&
      Object.keys(state.signedOutProfiles).length === 0
    ) {
      try {
        await this.#fileSystem.unlink(this.#filePath);
      } catch (error) {
        if (!isFileNotFound(error)) {
          throw new DesktopStorageError(
            "Desktop credential storage could not be cleared safely.",
          );
        }
      }
      return;
    }

    await this.#writeState(state);
  }

  async #readState(): Promise<StoredDesktopStateV1> {
    let serialized: string;
    try {
      serialized = await this.#fileSystem.readFile(this.#filePath, "utf8");
    } catch (error) {
      if (isFileNotFound(error)) {
        return emptyState();
      }
      throw new DesktopStorageError();
    }
    return parseState(serialized);
  }

  async #writeState(state: StoredDesktopStateV1): Promise<void> {
    const temporaryPath = `${this.#filePath}.${this.#createId()}.tmp`;
    try {
      await this.#fileSystem.mkdir(dirname(this.#filePath), {
        recursive: true,
        mode: DIRECTORY_MODE,
      });
      await this.#fileSystem.writeFile(temporaryPath, JSON.stringify(state), {
        encoding: "utf8",
        mode: FILE_MODE,
        flag: "wx",
      });
      await this.#fileSystem.rename(temporaryPath, this.#filePath);
    } catch {
      try {
        await this.#fileSystem.unlink(temporaryPath);
      } catch {
        // Best-effort cleanup only; never replace the original failure with details.
      }
      throw new DesktopStorageError(
        "Desktop credential storage could not be written safely.",
      );
    }
  }
}
