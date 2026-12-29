---
title: Backup, Restore, and Portability
description: Archive export and import guidance plus broader backup and migration posture.
---

# Backup, Restore, and Portability

This document describes the current archive portability model.

## Current Portability Mechanisms

OpenKeep currently provides portability through:

- archive snapshot export
- archive snapshot import
- object storage persistence for source files and derived artifacts
- PostgreSQL persistence for metadata and processing state

The user-facing control surface is in Settings under `Archive Portability`.

## Exporting a Snapshot

Use:

- `GET /api/archive/export`

The settings UI exposes this as `Export Snapshot`.

In the desktop app, this action uses the operating system's save dialog and streams
the snapshot from the active archive directly to the selected file. In the web app,
the snapshot remains available in the JSON editor for copying or importing.

An export reads the whole archive at one point in time. It fails with `409` and names the
documents if an original file is missing or damaged in object storage, because the snapshot
could not be imported. Uploading the same file again restores a missing original. If the
original is damaged, delete the document. Then export again. A missing
searchable PDF does not stop the export: the document is exported without one, and
reprocessing creates it again.

Use exports before:

- risky maintenance work
- migrations between environments
- bulk taxonomy cleanup
- major provider changes you may want to roll back from

## Importing a Snapshot

Use:

- `POST /api/archive/import`

The current import modes are:

- `replace`
- `merge`

Operational guidance:

- prefer `merge` when validating portability on a non-empty system
- use `replace` only with clear change control and backup confidence

A replace import makes the archive equal to the snapshot. Documents, tags, correspondents,
document types, custom categories, and audit events that the snapshot does not contain are
removed. A merge import adds the snapshot to the archive and updates the entries it contains.

Merge matches documents, files, tags, correspondents, and document types by id. It is meant
for snapshots of the same archive. To move an archive to another instance, use `replace` on a
new instance: every instance seeds its own document types, so merging into another instance
is answered with `409` and changes nothing. The same happens when an entry of the snapshot was
deleted here and created again, because it then has a different id. The message names the entry.

While an import runs, uploads and deletions are answered with `503`. A watch-folder scan leaves
its files in place and reports them with the reason `will_be_retried`; the next scan after the
import picks them up. An import that fails changes neither the
database nor the files of existing documents. It may leave original files in object storage
that no document uses.

Every original in a snapshot has to match its checksum. Otherwise the import is refused with
`400` before it changes anything.

The response lists `warnings` whenever the snapshot could not provide something. The web and
mobile settings show them with the import result.

## What a Snapshot Contains

| Data | Import |
| --- | --- |
| Documents, original files, searchable PDFs, pages, text blocks, chunks, embeddings | restored; documents belong to the importing user |
| Tags, correspondents, document types, processing jobs, audit events | restored |
| Categories | matched by slug, because their ids differ per instance; built-in categories map onto the built-in ones and take the name from the snapshot, custom ones are created |
| Correspondent aliases | restored |
| Document Q&A history | restored; the conversations of all users belong to the importing user |

These stay with the instance and are never exported:

- **Deadline reminders** record what this instance already delivered. A replace import keeps
  them for every document that remains, so nobody is reminded twice. A new instance arms its
  own reminders.
- **Users, API tokens, sessions, two-factor secrets, and preferences** belong to accounts.
- **The email ingestion log** belongs to the mailbox that this instance polls. An import does
  not change it.

## Snapshot Format Versions

`version` in the snapshot names its format. An instance exports the newest version it knows and
refuses versions it does not know.

- **Version 2** is the current format.
- **Version 1** was written by older releases and still imports. It does not contain
  categories, correspondent aliases, or Q&A history, and the import says so in `warnings`:
  - a replace import keeps the local aliases and Q&A entries whose correspondent or document
    is in the snapshot. The others are removed together with their correspondent or document,
    and the warning states both numbers
  - all local categories stay. A correspondent keeps its category if this instance has the
    category with that id, which is the case for a snapshot of the same instance; otherwise it
    is imported without a category
  - snapshots from before categories existed do not say which category a correspondent has. A
    correspondent that already exists in this instance then keeps its category
  - a merge import leaves the categories of existing correspondents alone

Older releases also exported file records whose object was missing. The import leaves out such
files if no document uses them. It imports documents without a missing searchable PDF and
counts them in `warnings`. It refuses a snapshot in which the original of a document is missing.

Export a new snapshot after upgrading, so that your backup contains everything.

## Snapshot Size

A snapshot is one JSON document with every original file inside, which makes it about a third
larger than the files. Check that you can still import what you export:

- the API accepts snapshots up to `ARCHIVE_IMPORT_MAX_BYTES`, 500 MiB by default. Larger
  requests are answered with `413`
- a reverse proxy in front of the API may have a lower limit for request bodies
- an archive that approaches 500 MiB has outgrown snapshots. Back up PostgreSQL and object
  storage directly instead

## What a Snapshot Is Not

A snapshot is not automatically a complete infrastructure backup strategy.

You should also account for:

- PostgreSQL data durability
- MinIO object durability
- environment configuration backup
- external provider credential recovery

## Recommended Backup Strategy

For serious environments, treat backup as a layered process:

1. export an archive snapshot
2. back up PostgreSQL data
3. back up MinIO data
4. back up deployment configuration and secrets through your secure secret-management process

## Restore Guidance

At a minimum, a restore-capable operational posture should preserve:

- database state
- object storage contents
- relevant environment configuration

If one of these is missing, the restored system may boot but behave as incomplete or inconsistent.

## Watch Folder as an Ingestion Channel

The watch folder is not a backup mechanism. It is an ingestion convenience.

It is best used for:

- controlled imports from external scanners or folders
- staged inbound file processing
- dry-run validation of a new ingestion source

A scan moves files to `processed/` or `failed/` inside the watch folder and never replaces a
file there. If the name is taken, the new file gets a number, such as `scan-2.pdf`.

## Migration Checklist

Before moving an environment:

1. export an archive snapshot
2. preserve PostgreSQL data
3. preserve MinIO objects
4. record active provider settings and secrets
5. verify readiness on the target environment
6. test document downloads, search, review, and upload after migration

## Related Documents

- [Deployment Guide](./deployment-guide.md)
- [Runbooks](./runbooks.md)
- [Settings and Admin](../user/settings-and-admin.md)
