import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  categories,
  auditEvents,
  correspondentAliases,
  correspondents,
  documentTagLinks,
  documentTypes,
  documents,
  tags,
} from "@openkeep/db";
import type {
  Category,
  CreateCategoryInput,
  UpdateCategoryInput,
  Correspondent,
  CreateCorrespondentInput,
  CreateDocumentTypeInput,
  CreateTagInput,
  DocumentType,
  MergeTaxonomyInput,
  Tag,
  UpdateCorrespondentInput,
  UpdateDocumentTypeInput,
  UpdateTagInput,
} from "@openkeep/types";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import slugify from "slugify";

import type { AuthenticatedPrincipal } from "../auth/auth.types";
import { DatabaseService, type DatabaseTransaction } from "../common/db/database.service";
import { CategoryAssignmentService } from "./category-assignment.service";
import { categorySlug } from "./default-categories";
import { DocumentTypePolicyService } from "../processing/document-type-policy.service";
import { normalizeCorrespondentName, tagSlug } from "../processing/normalization.util";
import { CorrespondentIntelligenceService } from "../explorer/correspondent-intelligence.service";

const SLUG_ATTEMPTS = 25;

@Injectable()
export class TaxonomiesService {
  constructor(
    @Inject(DatabaseService) private readonly databaseService: DatabaseService,
    @Inject(DocumentTypePolicyService)
    private readonly documentTypePolicyService: DocumentTypePolicyService,
    @Inject(forwardRef(() => CorrespondentIntelligenceService))
    private readonly correspondentIntelligenceService: CorrespondentIntelligenceService,
    @Inject(CategoryAssignmentService)
    private readonly categoryAssignmentService: CategoryAssignmentService,
  ) {}

  async listTags(): Promise<Tag[]> {
    return this.databaseService.db.select().from(tags).orderBy(asc(tags.name));
  }

  async createTag(input: CreateTagInput, principal: AuthenticatedPrincipal): Promise<Tag> {
    const [created] = await this.databaseService.db
      .insert(tags)
      .values({
        name: input.name.trim(),
        slug: tagSlug(input.name),
      })
      .returning();

    await this.recordAudit(principal.userId, "taxonomy.tag_created", {
      tagId: created.id,
      name: created.name,
    });
    return created;
  }

  async updateTag(
    id: string,
    input: UpdateTagInput,
    principal: AuthenticatedPrincipal,
  ): Promise<Tag> {
    await this.requireTag(id);
    const [updated] = await this.databaseService.db
      .update(tags)
      .set({
        name: input.name.trim(),
        slug: tagSlug(input.name),
      })
      .where(eq(tags.id, id))
      .returning();

    await this.recordAudit(principal.userId, "taxonomy.tag_updated", {
      tagId: id,
      name: updated!.name,
    });
    return updated!;
  }

  async deleteTag(id: string, principal: AuthenticatedPrincipal): Promise<{ deleted: true }> {
    await this.requireTag(id);
    await this.databaseService.db.transaction(async (tx) => {
      await this.replaceLockedTag(tx, id, null);
      await tx.delete(tags).where(eq(tags.id, id));
    });
    await this.recordAudit(principal.userId, "taxonomy.tag_deleted", {
      tagId: id,
    });
    return { deleted: true };
  }

  async mergeTag(
    sourceId: string,
    input: MergeTaxonomyInput,
    principal: AuthenticatedPrincipal,
  ): Promise<Tag> {
    if (sourceId === input.targetId) {
      throw new BadRequestException("Source and target tag must differ");
    }

    const target = await this.requireTag(input.targetId);
    await this.requireTag(sourceId);

    await this.databaseService.db.transaction(async (tx) => {
      await tx.execute(sql`
        DELETE FROM document_tag_links target
        USING document_tag_links source
        WHERE source.tag_id = ${sourceId}::uuid
          AND target.tag_id = ${input.targetId}::uuid
          AND target.document_id = source.document_id
      `);
      await tx
        .update(documentTagLinks)
        .set({
          tagId: input.targetId,
        })
        .where(eq(documentTagLinks.tagId, sourceId));
      await this.replaceLockedTag(tx, sourceId, input.targetId);
      await tx.delete(tags).where(eq(tags.id, sourceId));
    });

    await this.recordAudit(principal.userId, "taxonomy.tag_merged", {
      sourceId,
      targetId: input.targetId,
    });
    return target;
  }

  async listCategories(): Promise<Category[]> {
    return this.databaseService.db.select().from(categories).orderBy(asc(categories.name));
  }

  async createCategory(
    input: CreateCategoryInput,
    principal: AuthenticatedPrincipal,
  ): Promise<Category> {
    const name = input.name.trim();
    const [created] = await this.databaseService.db
      .insert(categories)
      .values({ name, slug: categorySlug(name), builtin: false })
      .returning();
    await this.recordAudit(principal.userId, "taxonomy.category_created", {
      categoryId: created.id,
      name: created.name,
    });
    return created;
  }

  /** Renaming keeps the slug: builtins stay resolvable by the assignment map. */
  async updateCategory(
    id: string,
    input: UpdateCategoryInput,
    principal: AuthenticatedPrincipal,
  ): Promise<Category> {
    const [existing] = await this.databaseService.db
      .select()
      .from(categories)
      .where(eq(categories.id, id))
      .limit(1);
    if (!existing) {
      throw new NotFoundException("Category not found");
    }
    const [updated] = await this.databaseService.db
      .update(categories)
      .set({ name: input.name.trim() })
      .where(eq(categories.id, id))
      .returning();
    await this.recordAudit(principal.userId, "taxonomy.category_updated", {
      categoryId: id,
      name: updated!.name,
    });
    return updated!;
  }

  async deleteCategory(
    id: string,
    principal: AuthenticatedPrincipal,
  ): Promise<{ deleted: true }> {
    const [existing] = await this.databaseService.db
      .select()
      .from(categories)
      .where(eq(categories.id, id))
      .limit(1);
    if (!existing) {
      throw new NotFoundException("Category not found");
    }
    if (existing.builtin) {
      throw new BadRequestException(
        "Builtin categories cannot be deleted; rename it instead. The canonical vocabulary keeps automatic assignment working.",
      );
    }
    // The FK set-nulls category_id; the stale source must go with it, or the
    // orphaned 'manual' would block every future automatic assignment.
    await this.databaseService.pool.query(
      `UPDATE correspondents SET category_source = NULL WHERE category_id = $1`,
      [id],
    );
    await this.databaseService.db.delete(categories).where(eq(categories.id, id));
    await this.recordAudit(principal.userId, "taxonomy.category_deleted", {
      categoryId: id,
      name: existing.name,
    });
    return { deleted: true };
  }

  async listCorrespondents(): Promise<Correspondent[]> {
    const rows = await this.databaseService.db
      .select({
        id: correspondents.id,
        name: correspondents.name,
        slug: correspondents.slug,
        summary: correspondents.summary,
        categoryId: correspondents.categoryId,
        categorySource: correspondents.categorySource,
        categoryName: categories.name,
      })
      .from(correspondents)
      .leftJoin(categories, eq(correspondents.categoryId, categories.id))
      .orderBy(asc(correspondents.name));
    return rows;
  }

  async createCorrespondent(
    input: CreateCorrespondentInput,
    principal: AuthenticatedPrincipal,
  ): Promise<Correspondent> {
    const trimmedName = input.name.trim();
    const normalizedName = this.normalizedCorrespondentName(trimmedName);
    const [existing] = await this.databaseService.db
      .select()
      .from(correspondents)
      .where(eq(correspondents.normalizedName, normalizedName))
      .limit(1);

    if (existing) {
      return existing;
    }

    let created: Correspondent | undefined;
    for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt += 1) {
      try {
        [created] = await this.databaseService.db
          .insert(correspondents)
          .values({
            name: trimmedName,
            slug: this.buildUniqueSlugCandidate(trimmedName, attempt),
            normalizedName,
          })
          .returning();
        break;
      } catch (error) {
        const [concurrent] = await this.databaseService.db
          .select()
          .from(correspondents)
          .where(eq(correspondents.normalizedName, normalizedName))
          .limit(1);

        if (concurrent) {
          return concurrent;
        }

        if (!this.isUniqueViolation(error)) {
          throw error;
        }
      }
    }

    if (!created) {
      throw new BadRequestException("Failed to create correspondent");
    }

    await this.recordAudit(principal.userId, "taxonomy.correspondent_created", {
      correspondentId: created.id,
      name: created.name,
    });
    await this.correspondentIntelligenceService.enqueueRefresh(created.id);
    return created;
  }

  async updateCorrespondent(
    id: string,
    input: UpdateCorrespondentInput,
    principal: AuthenticatedPrincipal,
  ): Promise<Correspondent> {
    const current = await this.requireCorrespondent(id);
    const name = input.name.trim();
    const updated =
      name === current.name ? current : await this.renameCorrespondent(id, name);

    if (input.categoryId !== undefined) {
      await this.categoryAssignmentService.setManualCategory(id, input.categoryId);
    }

    await this.recordAudit(principal.userId, "taxonomy.correspondent_updated", {
      correspondentId: id,
      name: updated.name,
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
    });
    return updated;
  }

  private async renameCorrespondent(id: string, name: string): Promise<Correspondent> {
    const normalizedName = this.normalizedCorrespondentName(name);
    const [taken] = await this.databaseService.db
      .select({ name: correspondents.name })
      .from(correspondents)
      .where(and(eq(correspondents.normalizedName, normalizedName), ne(correspondents.id, id)))
      .limit(1);
    if (taken) {
      throw new ConflictException(
        `The correspondent "${taken.name}" already has this name. Merge the two instead.`,
      );
    }

    for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt += 1) {
      try {
        const [renamed] = await this.databaseService.db
          .update(correspondents)
          .set({ name, normalizedName, slug: this.buildUniqueSlugCandidate(name, attempt) })
          .where(eq(correspondents.id, id))
          .returning();
        return renamed!;
      } catch (error) {
        if (!this.isUniqueViolation(error)) {
          throw error;
        }
      }
    }
    throw new ConflictException("Too many correspondents have names like this one. Choose a different name.");
  }

  async deleteCorrespondent(
    id: string,
    principal: AuthenticatedPrincipal,
  ): Promise<{ deleted: true }> {
    await this.requireCorrespondent(id);
    await this.databaseService.db.transaction(async (tx) => {
      await this.unlockDeleted(tx, "correspondentId", id);
      await tx.delete(correspondents).where(eq(correspondents.id, id));
    });
    await this.recordAudit(principal.userId, "taxonomy.correspondent_deleted", {
      correspondentId: id,
    });
    return { deleted: true };
  }

  async mergeCorrespondent(
    sourceId: string,
    input: MergeTaxonomyInput,
    principal: AuthenticatedPrincipal,
  ): Promise<Correspondent> {
    if (sourceId === input.targetId) {
      throw new BadRequestException("Source and target correspondent must differ");
    }

    const target = await this.requireCorrespondent(input.targetId);
    const source = await this.requireCorrespondent(sourceId);

    await this.databaseService.db.transaction(async (tx) => {
      await tx
        .update(documents)
        .set({
          correspondentId: input.targetId,
        })
        .where(eq(documents.correspondentId, sourceId));
      await this.replaceLockedId(tx, "correspondentId", sourceId, input.targetId);
      await this.moveCorrespondentNames(tx, source, input.targetId);
      await tx.delete(correspondents).where(eq(correspondents.id, sourceId));
    });

    await this.recordAudit(principal.userId, "taxonomy.correspondent_merged", {
      sourceId,
      targetId: input.targetId,
    });
    await this.correspondentIntelligenceService.enqueueRefresh(input.targetId);
    return target;
  }

  async listDocumentTypes(): Promise<DocumentType[]> {
    return this.databaseService.db.select().from(documentTypes).orderBy(asc(documentTypes.name));
  }

  async createDocumentType(
    input: CreateDocumentTypeInput,
    principal: AuthenticatedPrincipal,
  ): Promise<DocumentType> {
    const [created] = await this.databaseService.db
      .insert(documentTypes)
      .values({
        name: input.name.trim(),
        slug: this.createSlug(input.name),
        description: input.description ?? null,
        requiredFields: input.requiredFields ?? [],
      })
      .returning();

    this.documentTypePolicyService.invalidateCache();

    await this.recordAudit(principal.userId, "taxonomy.document_type_created", {
      documentTypeId: created.id,
      name: created.name,
    });
    return created;
  }

  async updateDocumentType(
    id: string,
    input: UpdateDocumentTypeInput,
    principal: AuthenticatedPrincipal,
  ): Promise<DocumentType> {
    const current = await this.requireDocumentType(id);
    const [updated] = await this.databaseService.db
      .update(documentTypes)
      .set({
        name: input.name?.trim() ?? current.name,
        slug: this.createSlug(input.name?.trim() ?? current.name),
        description: input.description === undefined ? current.description ?? null : input.description,
        requiredFields: input.requiredFields ?? current.requiredFields ?? [],
      })
      .where(eq(documentTypes.id, id))
      .returning();

    this.documentTypePolicyService.invalidateCache();

    await this.recordAudit(principal.userId, "taxonomy.document_type_updated", {
      documentTypeId: id,
      name: updated!.name,
    });
    return updated!;
  }

  async deleteDocumentType(
    id: string,
    principal: AuthenticatedPrincipal,
  ): Promise<{ deleted: true }> {
    await this.requireDocumentType(id);
    await this.databaseService.db.transaction(async (tx) => {
      await this.unlockDeleted(tx, "documentTypeId", id);
      await tx.delete(documentTypes).where(eq(documentTypes.id, id));
    });
    this.documentTypePolicyService.invalidateCache();
    await this.recordAudit(principal.userId, "taxonomy.document_type_deleted", {
      documentTypeId: id,
    });
    return { deleted: true };
  }

  async mergeDocumentType(
    sourceId: string,
    input: MergeTaxonomyInput,
    principal: AuthenticatedPrincipal,
  ): Promise<DocumentType> {
    if (sourceId === input.targetId) {
      throw new BadRequestException("Source and target document type must differ");
    }

    const target = await this.requireDocumentType(input.targetId);
    await this.requireDocumentType(sourceId);

    await this.databaseService.db.transaction(async (tx) => {
      await tx
        .update(documents)
        .set({
          documentTypeId: input.targetId,
        })
        .where(eq(documents.documentTypeId, sourceId));
      await this.replaceLockedId(tx, "documentTypeId", sourceId, input.targetId);
      await tx.delete(documentTypes).where(eq(documentTypes.id, sourceId));
    });

    this.documentTypePolicyService.invalidateCache();

    await this.recordAudit(principal.userId, "taxonomy.document_type_merged", {
      sourceId,
      targetId: input.targetId,
    });
    return target;
  }

  /** New documents that carry one of the source's names must resolve to the target. */
  private async moveCorrespondentNames(
    tx: DatabaseTransaction,
    source: Correspondent,
    targetId: string,
  ): Promise<void> {
    await tx
      .update(correspondentAliases)
      .set({ correspondentId: targetId, updatedAt: new Date() })
      .where(eq(correspondentAliases.correspondentId, source.id));

    const name = {
      correspondentId: targetId,
      alias: source.name,
      source: "merge",
      confidence: null,
      updatedAt: new Date(),
    };
    await tx
      .insert(correspondentAliases)
      .values({ ...name, normalizedAlias: this.normalizedCorrespondentName(source.name) })
      .onConflictDoUpdate({ target: correspondentAliases.normalizedAlias, set: name });
  }

  /**
   * Manual corrections lock ids inside `metadata.manual`, where no foreign key
   * follows them. Reprocessing writes a locked id back, so an id that no longer
   * exists would fail every later run of the document.
   */
  private async replaceLockedId(
    tx: DatabaseTransaction,
    field: "correspondentId" | "documentTypeId",
    sourceId: string,
    targetId: string,
  ): Promise<void> {
    await tx.execute(sql`
      UPDATE documents
      SET metadata = jsonb_set(
        metadata, ARRAY['manual', 'values', ${field}::text], to_jsonb(${targetId}::text))
      WHERE metadata -> 'manual' -> 'values' ->> ${field}::text = ${sourceId}
    `);
  }

  private async unlockDeleted(
    tx: DatabaseTransaction,
    field: "correspondentId" | "documentTypeId",
    id: string,
  ): Promise<void> {
    await tx.execute(sql`
      UPDATE documents
      SET metadata = jsonb_set(
        metadata #- ARRAY['manual', 'values', ${field}::text],
        '{manual,lockedFields}',
        (metadata #> '{manual,lockedFields}') - ${field}::text)
      WHERE metadata -> 'manual' -> 'values' ->> ${field}::text = ${id}
    `);
  }

  private async replaceLockedTag(
    tx: DatabaseTransaction,
    sourceId: string,
    targetId: string | null,
  ): Promise<void> {
    const remaining = sql`(metadata #> '{manual,values,tagIds}') - ${sourceId}::text`;
    const tagIds = targetId
      ? sql`${remaining} - ${targetId}::text || to_jsonb(${targetId}::text)`
      : remaining;
    await tx.execute(sql`
      UPDATE documents
      SET metadata = jsonb_set(metadata, '{manual,values,tagIds}', ${tagIds})
      WHERE metadata #> '{manual,values,tagIds}' ? ${sourceId}::text
    `);
  }

  private async requireTag(id: string): Promise<Tag> {
    const [row] = await this.databaseService.db.select().from(tags).where(eq(tags.id, id)).limit(1);
    if (!row) {
      throw new NotFoundException("Tag not found");
    }

    return row;
  }

  private async requireCorrespondent(id: string): Promise<Correspondent> {
    const [row] = await this.databaseService.db
      .select()
      .from(correspondents)
      .where(eq(correspondents.id, id))
      .limit(1);
    if (!row) {
      throw new NotFoundException("Correspondent not found");
    }

    return row;
  }

  private async requireDocumentType(id: string): Promise<DocumentType> {
    const [row] = await this.databaseService.db
      .select()
      .from(documentTypes)
      .where(eq(documentTypes.id, id))
      .limit(1);
    if (!row) {
      throw new NotFoundException("Document type not found");
    }

    return row;
  }

  private normalizedCorrespondentName(name: string): string {
    return normalizeCorrespondentName(name) ?? name.toLowerCase().replace(/\s+/g, " ");
  }

  private createSlug(input: string): string {
    return slugify(input, {
      lower: true,
      strict: true,
      trim: true,
    }).slice(0, 255);
  }

  private buildUniqueSlugCandidate(input: string, attempt: number): string {
    const baseSlug = this.createSlug(input) || "correspondent";
    if (attempt === 0) {
      return baseSlug;
    }

    const suffix = `-${attempt + 1}`;
    return `${baseSlug.slice(0, Math.max(1, 255 - suffix.length))}${suffix}`;
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "23505"
    );
  }

  private async recordAudit(
    actorUserId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.databaseService.db.insert(auditEvents).values({
      actorUserId,
      eventType,
      payload,
    });
  }
}
