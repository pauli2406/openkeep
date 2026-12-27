import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";

export type AppLanguage = "en" | "de";

export type TranslationKey =
  | "timeline.showMore"
  | "taxes.groupsHeading"
  | "import.stepsTitle"
  | "import.stepEmbedHint"
  | "import.stepExtractHint"
  | "import.stepOcrHint"
  | "import.stepUploadHint"
  | "import.dropHint"
  | "import.openOriginal"
  | "omnibar.followUpMore"
  | "omnibar.followUpSimilar"
  | "omnibar.followUpFrom"
  | "omnibar.suggestHighest"
  | "omnibar.suggestCompare"
  | "omnibar.suggestTag"
  | "omnibar.suggestType"
  | "omnibar.suggestTopics"
  | "omnibar.suggestSummarize"
  | "omnibar.suggestDeadlines"
  | "omnibar.suggestOverdue"
  | "omnibar.page"
  | "omnibar.noTextDetail"
  | "omnibar.noTextTitle"
  | "omnibar.documentFailed"
  | "omnibar.openDocument"
  | "omnibar.backToResults"
  | "omnibar.allSources"
  | "omnibar.answer"
  | "omnibar.followUp"
  | "omnibar.matchingDocuments"
  | "omnibar.pageAbbrev"
  | "omnibar.usedSourcesMany"
  | "omnibar.usedSourcesOne"
  | "omnibar.insufficient"
  | "omnibar.searchedMany"
  | "omnibar.searchedOne"
  | "omnibar.searching"
  | "omnibar.retry"
  | "omnibar.tryRephrasing"
  | "omnibar.retrievalFailed"
  | "omnibar.openFullSearch"
  | "omnibar.noMatches"
  | "omnibar.close"
  | "omnibar.clear"
  | "omnibar.sectionRecent"
  | "omnibar.description"
  | "omnibar.title"
  | "documentDetail.copyAnswer"
  | "documentDetail.qaFurtherMatches"
  | "documentDetail.qaStarterAction"
  | "documentDetail.qaStarterDates"
  | "documentDetail.qaStarterSummary"
  | "documentDetail.qaEmptyBody"
  | "documentDetail.qaStreamEnded"
  | "documentDetail.noValidationIssues"
  | "documentDetail.retry"
  | "documentDetail.rawMetadata"
  | "documentDetail.nextPage"
  | "documentDetail.previousPage"
  | "documentDetail.statusFailed"
  | "documentDetail.statusQueued"
  | "documentDetail.statusReady"
  | "documentDetail.download"
  | "documentDetail.moreActions"
  | "dossier.documentsError"
  | "dossier.loadingDocuments"
  | "dossier.openInExplorer"
  | "dossier.documentsFrom"
  | "dossier.noSummary"
  | "dossier.summary"
  | "dossier.noTypes"
  | "dossier.typeBreakdown"
  | "dossier.cancellation"
  | "dossier.renewal"
  | "dossier.policyReferences"
  | "dossier.insurance"
  | "dossier.noTimeline"
  | "dossier.timeline"
  | "dossier.noCurrentState"
  | "dossier.currentState"
  | "dossier.activity"
  | "dossier.noChanges"
  | "dossier.changes"
  | "dossier.noProvider"
  | "dossier.generating"
  | "dossier.unknownCategory"
  | "dossier.overview"
  | "dossier.undated"
  | "dossier.notAvailable"
  | "dossier.topType"
  | "dossier.latestType"
  | "dossier.latestAmount"
  | "dossier.latestPremium"
  | "dossier.metricChanges"
  | "dossier.metricLastDocument"
  | "dossier.metricDocuments"
  | "dossier.description"
  | "dossier.back"
  | "dossier.loadError"
  | "dossier.loading"
  | "shared.correspondentUnresolved"
  | "shared.classificationAmbiguous"
  | "shared.document"
  | "shared.deselectDocument"
  | "shared.selectDocument"
  | "shared.selected"
  | "shared.select"
  | "shared.noDocuments"
  | "shared.daysLeft"
  | "shared.daysOverdue"
  | "shared.open"
  | "shared.due"
  | "shared.noDeadlines"
  | "shared.sparklineLabel"
  | "shared.noActivity"
  | "groups.loadError"
  | "groups.categoriesHint"
  | "groups.correspondentsHint"
  | "groups.groupBy"
  | "documents.bulkFailed"
  | "documents.reprocessFailed"
  | "documents.reprocessQueueing"
  | "documents.reprocessDescription"
  | "documents.reprocessTitleMany"
  | "documents.reprocessTitleOne"
  | "documents.deleteFailed"
  | "documents.deleteNow"
  | "documents.deleteDescription"
  | "documents.deleteTitleMany"
  | "documents.deleteTitleOne"
  | "documents.queued"
  | "documents.processing"
  | "documents.statusFailed"
  | "documents.statusProcessing"
  | "documents.statusPending"
  | "documents.statusReady"
  | "filters.done"
  | "filters.remove"
  | "filters.sheetDescription"
  | "auth.truthSourcesDetail"
  | "filters.loadError"
  | "auth.truthSourcesTitle"
  | "filters.hide"
  | "auth.truthReadDetail"
  | "filters.show"
  | "auth.truthReadTitle"
  | "explorer.timelineError"
  | "auth.truthHostedDetail"
  | "explorer.loadingTimeline"
  | "auth.truthHostedTitle"
  | "explorer.empty"
  | "auth.brandHeadline"
  | "explorer.emptyTitle"
  | "explorer.loadError"
  | "explorer.loadingDocuments"
  | "explorer.showing"
  | "explorer.countCategories"
  | "explorer.countCorrespondents"
  | "explorer.countMany"
  | "explorer.countOne"
  | "explorer.viewGroups"
  | "explorer.viewTimeline"
  | "explorer.viewList"
  | "explorer.viewLabel"
  | "explorer.searchPlaceholder"
  | "twoFactor.requestFailed"
  | "twoFactor.disableFailed"
  | "twoFactor.invalidCode"
  | "twoFactor.startFailed"
  | "twoFactor.copied"
  | "twoFactor.copyCodes"
  | "twoFactor.recoveryOnce"
  | "twoFactor.recoveryDescription"
  | "twoFactor.recoveryTitle"
  | "twoFactor.confirmEnable"
  | "twoFactor.codeLabel"
  | "twoFactor.manualSecret"
  | "twoFactor.qrAlt"
  | "twoFactor.setupDescription"
  | "twoFactor.setupTitle"
  | "twoFactor.authCode"
  | "twoFactor.password"
  | "twoFactor.disableDescription"
  | "twoFactor.disableTitle"
  | "twoFactor.disable"
  | "twoFactor.enable"
  | "twoFactor.disabledHint"
  | "twoFactor.enabledHint"
  | "twoFactor.disabled"
  | "twoFactor.enabled"
  | "twoFactor.description"
  | "twoFactor.title"
  | "settings.snapshotSection"
  | "settings.sources"
  | "settings.importModeMerge"
  | "settings.importMode"
  | "settings.deleteTokenDescription"
  | "settings.deleteTokenTitle"
  | "settings.noApiTokensHint"
  | "settings.aiChatLanguageHint"
  | "settings.aiProcessingLanguageHint"
  | "settings.uiLanguageHint"
  | "settings.copy"
  | "settings.retry"
  | "settingsNav.providersDescription"
  | "settingsNav.taxonomyDescription"
  | "settingsNav.generalDescription"
  | "today.summary.openOnly"
  | "today.summary.open"
  | "today.summary.allClear"
  | "today.greeting.evening"
  | "today.greeting.afternoon"
  | "today.greeting.morning"
  | "root.loading"
  | "root.nav.today"
  | "root.nav.chat"
  | "root.nav.import"
  | "root.nav.profile"
  | "root.search.placeholder"
  | "root.offlineReadOnly"
  | "offline.uploadDisabled"
  | "offline.askDisabled"
  | "root.theme.toggle"
  | "root.nav.dashboard"
  | "root.nav.documents"
  | "root.nav.review"
  | "root.nav.taxes"
  | "taxes.eyebrow"
  | "taxes.title"
  | "taxes.description"
  | "taxes.yearPicker"
  | "taxes.loading"
  | "taxes.error"
  | "taxes.retry"
  | "taxes.empty"
  | "taxes.unfiled"
  | "taxes.metricDocuments"
  | "taxes.metricTotal"
  | "taxes.metricUnsummed"
  | "taxes.groupUnsummed"
  | "taxes.openInExplorer"
  | "taxes.noAmount"
  | "taxes.viaTag"
  | "taxes.viaType"
  | "taxes.viaBoth"
  | "taxes.viaTagHint"
  | "taxes.viaTypeHint"
  | "taxes.export"
  | "taxes.exporting"
  | "taxes.exportFailed"
  | "omnibar.goTaxes"
  | "root.nav.search"
  | "root.nav.upload"
  | "root.nav.settings"
  | "root.nav.logout"
  | "root.menu.open"
  | "root.menu.close"
  | "login.description"
  | "login.email"
  | "login.password"
  | "login.signIn"
  | "login.signingIn"
  | "login.needSetup"
  | "login.goToSetup"
  | "setup.title"
  | "setup.description"
  | "setup.displayName"
  | "setup.yourName"
  | "setup.email"
  | "setup.password"
  | "setup.passwordMin"
  | "setup.confirmPassword"
  | "setup.createAccount"
  | "setup.creatingAccount"
  | "setup.alreadySetup"
  | "setup.signIn"
  | "setup.errorPasswordLength"
  | "setup.errorPasswordsMatch"
  | "settings.title"
  | "settings.subtitle"
  | "settings.userProfile"
  | "settings.accountInfo"
  | "settings.displayName"
  | "settings.email"
  | "settings.role"
  | "settings.owner"
  | "settings.user"
  | "settings.languagePreferences"
  | "settings.languagePreferencesDescription"
  | "settings.uiLanguage"
  | "settings.aiProcessingLanguage"
  | "settings.aiChatLanguage"
  | "settings.english"
  | "settings.german"
  | "settings.saving"
  | "settings.savePreferences"
  | "settings.emailDigest"
  | "settings.emailDigestDescription"
  | "settings.preferencesSaved"
  | "settings.preferencesSaveFailed"
  | "settings.unknown"
  | "settings.failedToFetchTokens"
  | "settings.failedToCreateToken"
  | "settings.failedToDeleteToken"
  | "settings.apiTokensTitle"
  | "settings.apiTokensDescription"
  | "settings.createToken"
  | "settings.tokenCreated"
  | "settings.tokenCreatedDescription"
  | "settings.tokenShownOnce"
  | "settings.done"
  | "settings.createApiToken"
  | "settings.createApiTokenDescription"
  | "settings.name"
  | "settings.expiryOptional"
  | "settings.createTokenFailed"
  | "settings.cancel"
  | "settings.creating"
  | "settings.create"
  | "settings.loadTokensFailed"
  | "settings.noApiTokens"
  | "settings.lastUsed"
  | "settings.neverUsed"
  | "settings.expires"
  | "settings.noExpiry"
  | "settings.delete"
  | "settings.deleteConfirm"
  | "settings.yes"
  | "settings.no"
  | "settings.tokenNamePlaceholder"
  | "settings.taxonomyManagement"
  | "settings.taxonomyManagementDescription"
  | "settings.tags"
  | "settings.tagsDescription"
  | "settings.correspondents"
  | "settings.correspondentsDescription"
  | "settings.documentTypes"
  | "settings.documentTypesDescription"
  | "settings.failedToLoadTags"
  | "settings.failedToLoadCategories"
  | "settings.failedToCreateCategory"
  | "settings.failedToRenameCategory"
  | "settings.failedToDeleteCategory"
  | "settings.categoriesNoMerge"
  | "dossier.category"
  | "dossier.categoryNone"
  | "dossier.categorySetByYou"
  | "dossier.categoryAutomatic"
  | "dossier.categoryFailed"
  | "settings.failedToLoadCorrespondents"
  | "settings.failedToLoadDocumentTypes"
  | "settings.failedToCreateTag"
  | "settings.failedToCreateCorrespondent"
  | "settings.failedToCreateDocumentType"
  | "settings.failedToUpdateTag"
  | "settings.failedToUpdateCorrespondent"
  | "settings.failedToUpdateDocumentType"
  | "settings.failedToDeleteTag"
  | "settings.failedToDeleteCorrespondent"
  | "settings.failedToDeleteDocumentType"
  | "settings.failedToMergeTag"
  | "settings.failedToMergeCorrespondent"
  | "settings.failedToMergeDocumentType"
  | "settings.add"
  | "settings.save"
  | "settings.edit"
  | "settings.merge"
  | "settings.nameSuffix"
  | "settings.mergeInto"
  | "settings.selectTarget"
  | "settings.confirmMerge"
  | "settings.createItemPlaceholder"
  | "settings.createItemFailed"
  | "settings.loadItemsFailed"
  | "settings.noItemsCreated"
  | "settings.updateItemFailed"
  | "settings.archivePortability"
  | "settings.archivePortabilityDescription"
  | "settings.exportSnapshot"
  | "settings.dryRunEnabled"
  | "settings.dryRunDisabled"
  | "settings.scanWatchFolder"
  | "settings.exportArchiveFailed"
  | "settings.snapshotJson"
  | "settings.replace"
  | "settings.replaceArchiveTitle"
  | "settings.replaceArchiveDescription"
  | "settings.snapshotPlaceholder"
  | "settings.importSnapshot"
  | "settings.importArchiveFailed"
  | "settings.lastImportResult"
  | "settings.watchFolderScan"
  | "settings.watchFolderServer"
  | "settings.watchFolderServerDescription"
  | "settings.watchFolderStatusFailed"
  | "settings.emailInbox"
  | "settings.emailInboxDescription"
  | "settings.emailInboxStatusFailed"
  | "settings.emailInboxPollFailed"
  | "settings.pollNow"
  | "settings.lastPoll"
  | "settings.neverPolled"
  | "settings.emailImported"
  | "settings.emailSkipped"
  | "settings.emailRejected"
  | "settings.recentRejections"
  | "settings.lastScan"
  | "settings.lastImport"
  | "settings.neverScanned"
  | "settings.path"
  | "settings.imported"
  | "settings.duplicates"
  | "settings.unsupported"
  | "settings.failures"
  | "settings.planned"
  | "settings.total"
  | "settings.currentScanResults"
  | "settings.itemOne"
  | "settings.itemOther"
  | "settings.reason"
  | "settings.destination"
  | "settings.openDocument"
  | "settings.inspectExtractedFields"
  | "settings.currentScanIssues"
  | "settings.code"
  | "settings.recentScans"
  | "settings.liveScan"
  | "settings.failedToScanWatchFolder"
  | "settings.failedToLoadScanResultDetails"
  | "settings.failedToExportArchive"
  | "settings.failedToImportArchive"
  | "settings.failedToFetchStatus"
  | "settings.processingActivity"
  | "settings.processingActivityDescription"
  | "settings.loadingProcessingStatus"
  | "settings.failedToLoadProcessingStatus"
  | "settings.ocrQueue"
  | "settings.embedQueue"
  | "settings.totalDocs"
  | "settings.documentsByStatus"
  | "settings.recentJobs"
  | "settings.noProcessingJobs"
  | "settings.loadingExtractedFields"
  | "settings.failedToLoadExtractedFields"
  | "settings.noExtractedFieldsYet"
  | "settings.keyFieldExtractionUnavailable"
  | "settings.foundValues"
  | "settings.noKeyFieldsFound"
  | "settings.missingKeyFields"
  | "settings.noneMissing"
  | "settings.confidence"
  | "settings.threshold"
  | "settings.secondsAgo"
  | "settings.minutesAgo"
  | "settings.hoursAgo"
  | "settings.aiProviders"
  | "settings.aiProvidersDescription"
  | "settings.loadingProviderConfiguration"
  | "settings.unableToLoadProviderConfiguration"
  | "settings.chatModel"
  | "settings.active"
  | "settings.noChatProviderConfigured"
  | "settings.chatProviders"
  | "settings.configured"
  | "settings.notConfigured"
  | "settings.embeddingProviders"
  | "settings.available"
  | "settings.parseProviders"
  | "settings.fallback"
  | "settings.processingMode"
  | "settings.pendingReview"
  | "settings.failedToFetchHealth"
  | "settings.failedToFetchProviders"
  | "settings.failedToFetchReadiness"
  | "settings.systemHealth"
  | "settings.systemHealthDescription"
  | "settings.checkingHealth"
  | "settings.unableToReachServer"
  | "settings.server"
  | "settings.runningReadinessChecks"
  | "settings.readinessChecks"
  | "settings.ok"
  | "settings.fail"
  | "import.title"
  | "import.subtitle"
  | "import.dropHere"
  | "import.browse"
  | "import.watchNote"
  | "import.watchNoteTail"
  | "import.queue"
  | "import.processing"
  | "import.done"
  | "import.duplicate"
  | "import.failed"
  | "import.embeddingFailed"
  | "import.unsupportedFormat"
  | "import.oversized"
  | "import.review"
  | "import.retry"
  | "import.clearFinished"
  | "import.cancelAll"
  | "import.stageUpload"
  | "import.stageOcr"
  | "import.stageExtract"
  | "import.stageEmbed"
  | "import.filedAs"
  | "import.alreadyInArchive"
  | "import.pages"
  | "import.page"
  | "import.lastScan"
  | "import.pickedUpToday"
  | "upload.remove"
  | "upload.titleOverrideOptional"
  | "upload.autoDetectedFromContent"
  | "upload.clearAll"
  | "upload.uploading"
  | "upload.file"
  | "upload.files"
  | "upload.complete"
  | "upload.documentWas"
  | "upload.documentsWere"
  | "upload.uploadedSuccessfully"
  | "upload.failed"
  | "upload.viewDocuments"
  | "upload.uploadMore"
  | "today.title"
  | "today.due"
  | "today.task"
  | "today.openTasks"
  | "today.overdue"
  | "today.thisMonth"
  | "today.invoices"
  | "today.addFilter"
  | "today.sortedBy"
  | "today.dueDate"
  | "today.openCount"
  | "today.nothingDue"
  | "today.selectPrompt"
  | "today.extractedFields"
  | "today.needsReview"
  | "today.confirmAndFile"
  | "today.openDocument"
  | "today.openHint"
  | "today.confirmHint"
  | "today.nextHint"
  | "today.issueDate"
  | "today.reference"
  | "today.documentType"
  | "today.previewUnavailable"
  | "timeline.monthError"
  | "filters.title"
  | "filters.clear"
  | "filters.clearAll"
  | "filters.status"
  | "filters.year"
  | "filters.type"
  | "filters.correspondent"
  | "filters.tag"
  | "filters.category"
  | "filters.uncategorized"
  | "groups.byCorrespondents"
  | "groups.byCategories"
  | "groups.categoriesCaption"
  | "filters.date"
  | "filters.dateFrom"
  | "filters.dateTo"
  | "filters.amount"
  | "filters.min"
  | "filters.max"
  | "filters.searchPlaceholder"
  | "filters.noMatches"
  | "filters.chipSearch"
  | "groups.empty"
  | "groups.groupedBy"
  | "groups.caption"
  | "timeline.empty"
  | "timeline.emptyMonth"
  | "timeline.loadingMonth"
  | "timeline.unpaid"
  | "timeline.caption"
  | "documentDetail.needsReview"
  | "documentDetail.original"
  | "documentDetail.searchablePdf"
  | "documentDetail.confirm"
  | "documentDetail.fields"
  | "documentDetail.removeTag"
  | "documentDetail.addTag"
  | "documentDetail.searchCorrespondent"
  | "documentDetail.fieldLocked"
  | "documentDetail.fieldsLocked"
  | "documentDetail.moreFields"
  | "documentDetail.whyReview"
  | "documentDetail.processing"
  | "documentDetail.parseProvider"
  | "documentDetail.embedding"
  | "documentDetail.pages"
  | "documentDetail.chunks"
  | "documentDetail.discard"
  | "documentDetail.page"
  | "documentDetail.zoomIn"
  | "documentDetail.zoomOut"
  | "documentDetail.qa"
  | "omnibar.placeholder"
  | "omnibar.sectionAsk"
  | "omnibar.sectionDocuments"
  | "omnibar.sectionActions"
  | "omnibar.sectionJump"
  | "omnibar.goToday"
  | "omnibar.goDocuments"
  | "omnibar.goReview"
  | "omnibar.goImport"
  | "omnibar.goSettings"
  | "omnibar.kindCorrespondent"
  | "omnibar.kindType"
  | "omnibar.kindTag"
  | "omnibar.footerNavigate"
  | "omnibar.footerOpen"
  | "omnibar.footerAsk"
  | "omnibar.footerCommands"
  | "settingsNav.general"
  | "settingsNav.taxonomy"
  | "settingsNav.providers"
  | "documents.reprocess"
  | "documents.date"
  | "documents.selectAll"
  | "documents.flagReview"
  | "documents.flagFailed"
  | "documents.flagUnfiled"
  | "documents.selected"
  | "documents.bulkTag"
  | "documents.bulkSetType"
  | "documents.bulkTagTitle"
  | "documents.bulkTagDescription"
  | "documents.bulkTagAdd"
  | "documents.bulkTagRemove"
  | "documents.bulkPickTag"
  | "documents.bulkTypeTitle"
  | "documents.bulkTypeDescription"
  | "documents.bulkTypeNone"
  | "documents.bulkApply"
  | "documents.bulkCancel"
  | "documents.bulkPartialFailure"
  | "documents.bulkExport"
  | "documents.bulkDelete"
  | "documents.clearSelection"
  | "dashboard.noTasksInView"
  | "dashboard.correspondent"
  | "dashboard.document"
  | "dashboard.whatToDo"
  | "dashboard.amount"
  | "dashboard.deadline"
  | "dashboard.action"
  | "dashboard.unfiled"
  | "dashboard.documentFallback"
  | "dashboard.overdueDays"
  | "dashboard.daysLeft"
  | "dashboard.saving"
  | "dashboard.done"
  | "dashboard.failedToCompleteTask"
  | "dashboard.loadingAtlas"
  | "dashboard.failedToLoadInsights"
  | "dashboard.retry"
  | "dashboard.pendingReview"
  | "documentDetail.loadDoc"
  | "documentDetail.loadText"
  | "documentDetail.loadHistory"
  | "documentDetail.backToDocuments"
  | "documentDetail.notFound"
  | "documentDetail.returnToDocuments"
  | "documentDetail.documents"
  | "documentDetail.pendingReview"
  | "documentDetail.reviewResolved"
  | "documentDetail.preview"
  | "documentDetail.ocrText"
  | "documentDetail.intelligence"
  | "documentDetail.details"
  | "documentDetail.history"
  | "documentDetail.previewUnavailable"
  | "documentDetail.downloadFile"
  | "documentDetail.loadPreviewFailed"
  | "documentDetail.loadDocumentTextFailed"
  | "documentDetail.noOcr"
  | "documentDetail.documentPreviewTitle"
  | "documentDetail.loadingContent"
  | "documentDetail.browserNoVideo"
  | "documentDetail.browserNoAudio"
  | "documentDetail.unsupportedPreviewPrefix"
  | "documentDetail.unsupportedPreviewSuffix"
  | "documentDetail.failedToLoadTags"
  | "documentDetail.failedToLoadCorrespondents"
  | "documentDetail.failedToLoadDocumentTypes"
  | "documentDetail.failedToLoadDocumentPreview"
  | "documentDetail.failedToFetchProviders"
  | "documentDetail.failedToUpdateDocument"
  | "documentDetail.generatedSummary"
  | "documentDetail.summaryGenerating"
  | "documentDetail.summaryRegenerate"
  | "documentDetail.summaryFailed"
  | "documentDetail.summaryStreamEnded"
  | "documentDetail.titleCandidate"
  | "documentDetail.provider"
  | "documentDetail.typeSpecificFields"
  | "documentDetail.noExtractedFields"
  | "documentDetail.source"
  | "documentDetail.arrivedByEmail"
  | "documentDetail.location"
  | "documentDetail.pageWord"
  | "documentDetail.lineWord"
  | "documentDetail.taggingCorrespondent"
  | "documentDetail.correspondent"
  | "documentDetail.strategy"
  | "documentDetail.validation"
  | "documentDetail.warnings"
  | "documentDetail.errors"
  | "documentDetail.runId"
  | "documentDetail.providerOrder"
  | "documentDetail.documentHistory"
  | "documentDetail.noAuditEvents"
  | "documentDetail.metadata"
  | "documentDetail.edit"
  | "documentDetail.save"
  | "documentDetail.failedToSaveChanges"
  | "documentDetail.savingWillLock"
  | "documentDetail.lockedFieldsSticky"
  | "documentDetail.changedFieldsSticky"
  | "documentDetail.title"
  | "documentDetail.selectCorrespondent"
  | "documentDetail.noCorrespondent"
  | "documentDetail.addNewCorrespondent"
  | "documentDetail.add"
  | "documentDetail.createCorrespondentHelp"
  | "documentDetail.failedToCreateCorrespondent"
  | "documentDetail.savingWillLockField"
  | "documentDetail.unknown"
  | "documentDetail.documentType"
  | "documentDetail.selectDocumentType"
  | "documentDetail.noDocumentType"
  | "documentDetail.unclassified"
  | "documentDetail.issueDate"
  | "documentDetail.currency"
  | "documentDetail.unlock"
  | "documentDetail.documentIntelligence"
  | "documentDetail.noAgentIntelligence"
  | "documentDetail.routing"
  | "documentDetail.type"
  | "documentDetail.subtype"
  | "documentDetail.model"
  | "documentDetail.pipeline"
  | "documentDetail.framework"
  | "documentDetail.status"
  | "documentDetail.system"
  | "documentDetail.noTags"
  | "documentDetail.taxonomyOptionsLoadFailed"
  | "documentDetail.manualOverrides"
  | "documentDetail.none"
  | "documentDetail.removed"
  | "documentDetail.lockedField"
  | "documentDetail.lockedFields"
  | "documentDetail.stickyOverrideHint"
  | "documentDetail.clear"
  | "documentDetail.failedToClearOverride"
  | "documentDetail.confidence"
  | "documentDetail.processingStatus"
  | "documentDetail.embeddingStatus"
  | "documentDetail.ocrProvider"
  | "documentDetail.embeddingModel"
  | "documentDetail.created"
  | "documentDetail.processed"
  | "documentDetail.documentClass"
  | "documentDetail.requiredFields"
  | "documentDetail.missingFields"
  | "documentDetail.threshold"
  | "documentDetail.resolveReview"
  | "documentDetail.requeue"
  | "documentDetail.failedToResolveReview"
  | "documentDetail.failedToRequeue"
  | "documentDetail.actions"
  | "documentDetail.reprocessDocument"
  | "documentDetail.failedToReprocessDocument"
  | "documentDetail.downloadOriginal"
  | "documentDetail.downloadSearchable"
  | "documentDetail.downloadFailed"
  | "documentDetail.deleteDocument"
  | "documentDetail.cannotDeleteWhileProcessing"
  | "documentDetail.failedToDeleteDocument"
  | "documentDetail.lastProcessingError"
  | "documentDetail.reprocessDialogTitle"
  | "documentDetail.reprocessDialogDescription"
  | "documentDetail.selectProvider"
  | "documentDetail.active"
  | "documentDetail.fallback"
  | "documentDetail.lastProcessedWith"
  | "documentDetail.cancel"
  | "documentDetail.reprocessing"
  | "documentDetail.reprocess"
  | "documentDetail.deleteDialogTitle"
  | "documentDetail.deleteDialogDescription"
  | "documentDetail.deleting"
  | "documentDetail.deletePermanently"
  | "documentDetail.dueDate"
  | "documentDetail.expiryDate"
  | "documentDetail.amount"
  | "documentDetail.referenceNumber"
  | "documentDetail.holderName"
  | "documentDetail.issuingAuthority"
  | "documentDetail.tags"
  | "documentDetail.filterTags"
  | "documentDetail.selectedTags"
  | "documentDetail.searchAddTag"
  | "documentDetail.matchingTags"
  | "documentDetail.createTag"
  | "documentDetail.savingWillLockAmountFields"
  | "documentDetail.savingWillLockTagSelection"
  | "documentDetail.failedToCreateTag"
  | "documentDetail.allMatchingTagsSelected"
  | "documentDetail.noTagsMatchFilter"
  | "documentDetail.noTagsAvailable"
  | "documentDetail.askAboutDocument"
  | "documentDetail.clearHistory"
  | "documentDetail.referencedExcerpts"
  | "documentDetail.searchingChunks"
  | "documentDetail.failedToAnswer"
  | "documentDetail.askQuestionPlaceholder"
  | "documentDetail.ask";

const messages: Record<AppLanguage, Record<TranslationKey, string>> = {
  en: {
    "timeline.showMore": "Show more ({shown} of {total})",
    "taxes.groupsHeading": "By document type",
    "import.stepsTitle": "What happens to each file",
    "import.stepEmbedHint": "Makes it searchable",
    "import.stepExtractHint": "Finds sender, dates and amounts",
    "import.stepOcrHint": "Reads the text, even from scans",
    "import.stepUploadHint": "Stored safely in your archive",
    "import.dropHint": "The upload starts right away.",
    "import.openOriginal": "Open original",
    "omnibar.followUpMore": "Tell me more about \"{query}\"",
    "omnibar.followUpSimilar": "Show me similar {name} documents",
    "omnibar.followUpFrom": "What other documents are from {name}?",
    "omnibar.suggestHighest": "What are my highest value documents?",
    "omnibar.suggestCompare": "Compare documents from {year} vs {previous}",
    "omnibar.suggestTag": "What documents are tagged \"{name}\"?",
    "omnibar.suggestType": "Show me all documents of type {name}",
    "omnibar.suggestTopics": "What are the key topics in {name} documents?",
    "omnibar.suggestSummarize": "Summarize my documents from {name}",
    "omnibar.suggestDeadlines": "What are my upcoming deadlines this month?",
    "omnibar.suggestOverdue": "What documents are overdue and need attention?",
    "omnibar.page": "Page {page}",
    "omnibar.noTextDetail": "This document has no text content to preview.",
    "omnibar.noTextTitle": "No text available",
    "omnibar.documentFailed": "Failed to load document",
    "omnibar.openDocument": "Open document",
    "omnibar.backToResults": "Back to results",
    "omnibar.allSources": "All sources",
    "omnibar.answer": "Answer",
    "omnibar.followUp": "Follow up",
    "omnibar.matchingDocuments": "Matching documents",
    "omnibar.pageAbbrev": "p.",
    "omnibar.usedSourcesMany": "Used {count} sources",
    "omnibar.usedSourcesOne": "Used 1 source",
    "omnibar.insufficient": "Not enough evidence in your archive to answer this question confidently.",
    "omnibar.searchedMany": "Searched your archive, {count} matches",
    "omnibar.searchedOne": "Searched your archive, 1 match",
    "omnibar.searching": "Searching your archive…",
    "omnibar.retry": "Retry",
    "omnibar.tryRephrasing": "Try rephrasing your question.",
    "omnibar.retrievalFailed": "Archive retrieval failed",
    "omnibar.openFullSearch": "Open full search",
    "omnibar.noMatches": "Nothing matches that.",
    "omnibar.close": "Close",
    "omnibar.clear": "Clear",
    "omnibar.sectionRecent": "Recent",
    "omnibar.description": "Search your archive, ask it a question or jump to a page.",
    "omnibar.title": "Search and ask",
    "documentDetail.copyAnswer": "Copy answer",
    "documentDetail.qaFurtherMatches": "Further matches",
    "documentDetail.qaStarterAction": "What do I have to pay or do?",
    "documentDetail.qaStarterDates": "Which dates matter here?",
    "documentDetail.qaStarterSummary": "Summarize the key points",
    "documentDetail.qaEmptyBody": "Answers come only from this document and show the passages they rest on.",
    "documentDetail.qaStreamEnded": "The archive ended the answer stream unexpectedly.",
    "documentDetail.noValidationIssues": "No issues found.",
    "documentDetail.retry": "Retry",
    "documentDetail.rawMetadata": "Raw metadata",
    "documentDetail.nextPage": "Next page",
    "documentDetail.previousPage": "Previous page",
    "documentDetail.statusFailed": "Failed",
    "documentDetail.statusQueued": "Queued",
    "documentDetail.statusReady": "Ready",
    "documentDetail.download": "Download",
    "documentDetail.moreActions": "More actions",
    "dossier.documentsError": "Failed to load the document list for this correspondent.",
    "dossier.loadingDocuments": "Loading correspondent documents",
    "dossier.openInExplorer": "Open in explorer",
    "dossier.documentsFrom": "Documents from {name}",
    "dossier.noSummary": "No summary available yet.",
    "dossier.summary": "Summary",
    "dossier.noTypes": "No document types yet.",
    "dossier.typeBreakdown": "Type breakdown",
    "dossier.cancellation": "Cancellation",
    "dossier.renewal": "Renewal",
    "dossier.policyReferences": "Policy references",
    "dossier.insurance": "Insurance lens",
    "dossier.noTimeline": "No timeline highlights available yet.",
    "dossier.timeline": "Timeline highlights",
    "dossier.noCurrentState": "No current-state facts available yet.",
    "dossier.currentState": "Current state",
    "dossier.activity": "Documents per month",
    "dossier.noChanges": "No major changes detected yet.",
    "dossier.changes": "Key changes",
    "dossier.noProvider": "No LLM provider is configured for correspondent intelligence yet.",
    "dossier.generating": "Intelligence generation is in progress. This page will refresh automatically when the dossier is ready.",
    "dossier.unknownCategory": "Unknown category",
    "dossier.overview": "Relationship overview",
    "dossier.undated": "Undated",
    "dossier.notAvailable": "n/a",
    "dossier.topType": "Top type",
    "dossier.latestType": "Latest type",
    "dossier.latestAmount": "Latest amount",
    "dossier.latestPremium": "Latest premium",
    "dossier.metricChanges": "Detected changes",
    "dossier.metricLastDocument": "Last document",
    "dossier.metricDocuments": "Documents",
    "dossier.description": "A living dossier for one relationship: overview, detected changes, milestones, domain-specific signals, and the underlying document trail.",
    "dossier.back": "Back to dashboard",
    "dossier.loadError": "Failed to load correspondent insights.",
    "dossier.loading": "Loading correspondent dossier",
    "shared.correspondentUnresolved": "Correspondent unresolved",
    "shared.classificationAmbiguous": "Classification ambiguous",
    "shared.document": "Document",
    "shared.deselectDocument": "Deselect {title}",
    "shared.selectDocument": "Select {title}",
    "shared.selected": "Selected",
    "shared.select": "Select",
    "shared.noDocuments": "No documents found for the current selection.",
    "shared.daysLeft": "{days}d left",
    "shared.daysOverdue": "{days}d overdue",
    "shared.open": "Open",
    "shared.due": "due",
    "shared.noDeadlines": "No deadlines in view",
    "shared.sparklineLabel": "Monthly activity sparkline",
    "shared.noActivity": "No monthly activity yet",
    "groups.loadError": "Could not load the groups.",
    "groups.categoriesHint": "Life domains with their top correspondents. Click a card to open its documents.",
    "groups.correspondentsHint": "The bar shows each correspondent's share of the documents. Click a card to open them.",
    "groups.groupBy": "Group by",
    "documents.bulkFailed": "The change could not be applied. Please try again.",
    "documents.reprocessFailed": "The selected documents could not be reprocessed.",
    "documents.reprocessQueueing": "Queueing",
    "documents.reprocessDescription": "This will queue the selected documents for OCR and metadata extraction again. Manual overrides remain locked.",
    "documents.reprocessTitleMany": "Reprocess {count} documents?",
    "documents.reprocessTitleOne": "Reprocess 1 document?",
    "documents.deleteFailed": "One or more documents could not be deleted.",
    "documents.deleteNow": "Delete now",
    "documents.deleteDescription": "This removes the selected archive records immediately. Use this when you want a clean re-ingest or to clear obvious mistakes in bulk.",
    "documents.deleteTitleMany": "Delete {count} documents?",
    "documents.deleteTitleOne": "Delete 1 document?",
    "documents.queued": "Queued",
    "documents.processing": "Processing",
    "documents.statusFailed": "Failed",
    "documents.statusProcessing": "Processing",
    "documents.statusPending": "Pending",
    "documents.statusReady": "Ready",
    "filters.done": "Done",
    "filters.remove": "Remove filter",
    "filters.sheetDescription": "Narrow down the documents shown.",
    "auth.truthSourcesDetail": "Ask a question and every answer points to the passage it came from.",
    "filters.loadError": "Could not load the filters.",
    "auth.truthSourcesTitle": "Answers show their sources",
    "filters.hide": "Hide filters",
    "auth.truthReadDetail": "OCR and extraction turn scans into searchable text, dates and amounts.",
    "filters.show": "Show filters",
    "auth.truthReadTitle": "It reads what you file",
    "explorer.timelineError": "Could not load the timeline.",
    "auth.truthHostedDetail": "The archive, its database and its files live on hardware you control.",
    "explorer.loadingTimeline": "Loading timeline",
    "auth.truthHostedTitle": "You host it",
    "explorer.empty": "No documents match the current filters.",
    "auth.brandHeadline": "Every document kept, read and ready to answer.",
    "explorer.emptyTitle": "No documents found",
    "explorer.loadError": "Could not load the documents.",
    "explorer.loadingDocuments": "Loading documents",
    "explorer.showing": "Showing {shown} of {total}",
    "explorer.countCategories": "{count} categories",
    "explorer.countCorrespondents": "{count} correspondents",
    "explorer.countMany": "{count} documents",
    "explorer.countOne": "1 document",
    "explorer.viewGroups": "Groups",
    "explorer.viewTimeline": "Timeline",
    "explorer.viewList": "List",
    "explorer.viewLabel": "View",
    "explorer.searchPlaceholder": "Search titles, snippets, or archive terms",
    "twoFactor.requestFailed": "Request failed",
    "twoFactor.disableFailed": "Failed to disable two-factor",
    "twoFactor.invalidCode": "Invalid authentication code",
    "twoFactor.startFailed": "Failed to start enrollment",
    "twoFactor.copied": "Copied",
    "twoFactor.copyCodes": "Copy codes",
    "twoFactor.recoveryOnce": "These codes are shown only once.",
    "twoFactor.recoveryDescription": "Store these somewhere safe. Each code works once and lets you sign in if you lose access to your authenticator.",
    "twoFactor.recoveryTitle": "Save your recovery codes",
    "twoFactor.confirmEnable": "Confirm & enable",
    "twoFactor.codeLabel": "6-digit code",
    "twoFactor.manualSecret": "Or enter this secret manually",
    "twoFactor.qrAlt": "TOTP QR code",
    "twoFactor.setupDescription": "Scan the QR code with your authenticator app, then enter the 6-digit code to confirm.",
    "twoFactor.setupTitle": "Set up two-factor authentication",
    "twoFactor.authCode": "Authentication code",
    "twoFactor.password": "Password",
    "twoFactor.disableDescription": "Confirm with your password and a current code (or a recovery code).",
    "twoFactor.disableTitle": "Disable two-factor authentication",
    "twoFactor.disable": "Disable",
    "twoFactor.enable": "Enable",
    "twoFactor.disabledHint": "Add a second factor for stronger protection.",
    "twoFactor.enabledHint": "Two-factor authentication is active on your account.",
    "twoFactor.disabled": "Disabled",
    "twoFactor.enabled": "Enabled",
    "twoFactor.description": "Protect your account with a time-based one-time code (TOTP) from an authenticator app in addition to your password.",
    "twoFactor.title": "Two-Factor Authentication",
    "settings.snapshotSection": "Snapshot",
    "settings.sources": "Incoming documents",
    "settings.importModeMerge": "Merge",
    "settings.importMode": "Import mode",
    "settings.deleteTokenDescription": "Anything using it loses access right away. This can't be undone.",
    "settings.deleteTokenTitle": "Delete this token?",
    "settings.noApiTokensHint": "Create a token to let scripts and other tools reach your archive.",
    "settings.aiChatLanguageHint": "The language answers come back in when you ask your archive.",
    "settings.aiProcessingLanguageHint": "Summaries and metadata the AI writes for new documents.",
    "settings.uiLanguageHint": "Menus, labels and messages in this app.",
    "settings.copy": "Copy",
    "settings.retry": "Retry",
    "settingsNav.providersDescription": "What reads, indexes and answers for your archive. Providers are chosen in the server's environment.",
    "settingsNav.taxonomyDescription": "Clean up the tags, correspondents, types and categories your documents are filed under.",
    "settingsNav.generalDescription": "Language, archive portability and the state of this server.",
    "today.summary.openOnly": "{open} open, none of them overdue.",
    "today.summary.open": "{open} open, {overdue} of them overdue.",
    "today.summary.allClear": "Your archive is in order. Nothing is waiting for you.",
    "today.greeting.evening": "Good evening",
    "today.greeting.afternoon": "Good afternoon",
    "today.greeting.morning": "Good morning",
    "root.loading": "Loading...",
    "root.nav.today": "Today",
    "root.nav.chat": "Chat",
    "root.nav.import": "Import",
    "root.nav.profile": "Profile",
    "root.search.placeholder": "Ask the archive",
    "root.offlineReadOnly":
      "Offline copy — read only. Changes, imports, and AI answers are unavailable until the archive is reachable again.",
    "offline.uploadDisabled":
      "Importing needs a live archive connection. This archive is open read-only from its offline copy.",
    "offline.askDisabled": "AI answers need a live archive connection.",
    "root.theme.toggle": "Toggle theme",
    "root.nav.dashboard": "Dashboard",
    "root.nav.documents": "Documents",
    "root.nav.review": "Review",
    "root.nav.taxes": "Taxes",
    "taxes.eyebrow": "Tax Year",
    "taxes.title": "Tax year {year}",
    "taxes.description":
      "Everything that belongs to this tax year, grouped the way an accountant thinks. Membership follows the tax tag and the tax document types — remove the tag on a document to take it out.",
    "taxes.yearPicker": "Year",
    "taxes.loading": "Loading the tax year",
    "taxes.error": "Failed to load the tax year.",
    "taxes.retry": "Retry",
    "taxes.empty": "Nothing is filed under tax year {year} yet. Documents join it via the tax tag or a tax document type.",
    "taxes.unfiled": "Unfiled",
    "taxes.metricDocuments": "Documents",
    "taxes.metricTotal": "Total ({currency})",
    "taxes.metricUnsummed": "Without amount",
    "taxes.groupUnsummed": "{count} without amount",
    "taxes.openInExplorer": "Open in explorer",
    "taxes.noAmount": "No amount",
    "taxes.viaTag": "Tag",
    "taxes.viaType": "Type",
    "taxes.viaBoth": "Tag + Type",
    "taxes.viaTagHint": "Included because it carries the tax tag. Remove the tag on the document to take it out of the year.",
    "taxes.viaTypeHint": "Included because its document type is tax-relevant.",
    "taxes.export": "Export year",
    "taxes.exporting": "Exporting…",
    "taxes.exportFailed": "Export failed. Try again.",
    "root.nav.search": "Search",
    "root.nav.upload": "Upload",
    "root.nav.settings": "Settings",
    "root.nav.logout": "Logout",
    "root.menu.open": "Open menu",
    "root.menu.close": "Close menu",
    "login.description": "Sign in to your document archive",
    "login.email": "Email",
    "login.password": "Password",
    "login.signIn": "Sign in",
    "login.signingIn": "Signing in...",
    "login.needSetup": "Need to set up?",
    "login.goToSetup": "Go to setup",
    "setup.title": "Create your account",
    "setup.description": "Set up the initial owner account for your OpenKeep archive",
    "setup.displayName": "Display name",
    "setup.yourName": "Your name",
    "setup.email": "Email",
    "setup.password": "Password",
    "setup.passwordMin": "Minimum 12 characters",
    "setup.confirmPassword": "Confirm password",
    "setup.createAccount": "Create account",
    "setup.creatingAccount": "Creating account...",
    "setup.alreadySetup": "Already set up?",
    "setup.signIn": "Sign in",
    "setup.errorPasswordLength": "Password must be at least 12 characters",
    "setup.errorPasswordsMatch": "Passwords do not match",
    "settings.title": "Settings",
    "settings.subtitle": "Manage your account and system configuration",
    "settings.userProfile": "User Profile",
    "settings.accountInfo": "Your account information",
    "settings.displayName": "Display Name",
    "settings.email": "Email",
    "settings.role": "Role",
    "settings.owner": "Owner",
    "settings.user": "User",
    "settings.languagePreferences": "Language Preferences",
    "settings.languagePreferencesDescription": "Choose the app language and how AI should process and answer.",
    "settings.uiLanguage": "UI language",
    "settings.aiProcessingLanguage": "AI processing language",
    "settings.aiChatLanguage": "AI chat answer language",
    "settings.english": "English",
    "settings.german": "German",
    "settings.saving": "Saving...",
    "settings.savePreferences": "Save preferences",
    "settings.emailDigest": "Daily deadline digest by email",
    "settings.emailDigestDescription": "One email a day listing overdue, due-today, and upcoming deadlines. Requires the server to have SMTP configured.",
    "settings.preferencesSaved": "Preferences saved.",
    "settings.preferencesSaveFailed": "Failed to save preferences.",
    "settings.unknown": "Unknown",
    "settings.failedToFetchTokens": "Failed to fetch tokens",
    "settings.failedToCreateToken": "Failed to create token",
    "settings.failedToDeleteToken": "Failed to delete token",
    "settings.apiTokensTitle": "API Tokens",
    "settings.apiTokensDescription": "Manage API tokens for programmatic access",
    "settings.createToken": "Create Token",
    "settings.tokenCreated": "Token Created",
    "settings.tokenCreatedDescription": "Copy this token now. It will not be shown again.",
    "settings.tokenShownOnce": "This token will only be shown once. Store it securely.",
    "settings.done": "Done",
    "settings.createApiToken": "Create API Token",
    "settings.createApiTokenDescription": "Create a new token for API access",
    "settings.name": "Name",
    "settings.expiryOptional": "Expiry date (optional)",
    "settings.createTokenFailed": "Failed to create token. Please try again.",
    "settings.cancel": "Cancel",
    "settings.creating": "Creating...",
    "settings.create": "Create",
    "settings.loadTokensFailed": "Failed to load tokens.",
    "settings.noApiTokens": "No API tokens created yet",
    "settings.lastUsed": "Last used",
    "settings.neverUsed": "Never used",
    "settings.expires": "Expires",
    "settings.noExpiry": "No expiry",
    "settings.delete": "Delete",
    "settings.deleteConfirm": "Delete?",
    "settings.yes": "Yes",
    "settings.no": "No",
    "settings.tokenNamePlaceholder": "e.g. CI/CD Pipeline",
    "settings.taxonomyManagement": "Taxonomy Management",
    "settings.taxonomyManagementDescription": "Curate AI-generated labels for tags, correspondents, and document types.",
    "settings.tags": "Tags",
    "settings.tagsDescription": "Lightweight categories used across the archive.",
    "settings.correspondents": "Correspondents",
    "settings.correspondentsDescription": "Organizations and people detected as senders or counterparties.",
    "settings.documentTypes": "Document Types",
    "settings.documentTypesDescription": "Stable type labels such as invoice, contract, or statement.",
    "settings.failedToLoadTags": "Failed to load tags",
    "settings.failedToLoadCategories": "Failed to load categories.",
    "settings.failedToCreateCategory": "Failed to create the category.",
    "settings.failedToRenameCategory": "Failed to rename the category.",
    "settings.failedToDeleteCategory": "Failed to delete the category.",
    "settings.categoriesNoMerge": "Categories cannot be merged.",
    "dossier.category": "Category",
    "dossier.categoryNone": "No category",
    "dossier.categorySetByYou": "set by you",
    "dossier.categoryAutomatic": "assigned automatically",
    "dossier.categoryFailed": "The category could not be changed.",
    "settings.failedToLoadCorrespondents": "Failed to load correspondents",
    "settings.failedToLoadDocumentTypes": "Failed to load document types",
    "settings.failedToCreateTag": "Failed to create tag",
    "settings.failedToCreateCorrespondent": "Failed to create correspondent",
    "settings.failedToCreateDocumentType": "Failed to create document type",
    "settings.failedToUpdateTag": "Failed to update tag",
    "settings.failedToUpdateCorrespondent": "Failed to update correspondent",
    "settings.failedToUpdateDocumentType": "Failed to update document type",
    "settings.failedToDeleteTag": "Failed to delete tag",
    "settings.failedToDeleteCorrespondent": "Failed to delete correspondent",
    "settings.failedToDeleteDocumentType": "Failed to delete document type",
    "settings.failedToMergeTag": "Failed to merge tag",
    "settings.failedToMergeCorrespondent": "Failed to merge correspondent",
    "settings.failedToMergeDocumentType": "Failed to merge document type",
    "settings.add": "Add",
    "settings.save": "Save",
    "settings.edit": "Edit",
    "settings.merge": "Merge",
    "settings.nameSuffix": "name",
    "settings.mergeInto": "Merge Into",
    "settings.selectTarget": "Select target",
    "settings.confirmMerge": "Confirm Merge",
    "settings.createItemPlaceholder": "Enter a name",
    "settings.createItemFailed": "Failed to create item.",
    "settings.loadItemsFailed": "Failed to load items.",
    "settings.noItemsCreated": "No items created yet.",
    "settings.updateItemFailed": "Failed to update item.",
    "settings.archivePortability": "Archive Portability",
    "settings.archivePortabilityDescription": "Export snapshots, restore them, and trigger watch-folder ingestion.",
    "settings.exportSnapshot": "Export Snapshot",
    "settings.dryRunEnabled": "Dry Run Enabled",
    "settings.dryRunDisabled": "Dry Run Disabled",
    "settings.scanWatchFolder": "Scan Watch Folder",
    "settings.exportArchiveFailed": "Failed to export archive.",
    "settings.snapshotJson": "Snapshot JSON",
    "settings.replace": "Replace",
    "settings.replaceArchiveTitle": "Replace the archive?",
    "settings.replaceArchiveDescription": "The snapshot replaces everything in the archive. Documents it does not contain are deleted. This cannot be undone.",
    "settings.snapshotPlaceholder": "Export a snapshot or paste one here for import",
    "settings.importSnapshot": "Import Snapshot",
    "settings.importArchiveFailed": "Failed to import archive.",
    "settings.lastImportResult": "Last Import Result",
    "settings.watchFolderScan": "Watch Folder Scan",
    "settings.watchFolderServer": "Server Watch Folder",
    "settings.watchFolderServerDescription": "This is the archive server's configured ingestion folder, not a folder on this desktop.",
    "settings.watchFolderStatusFailed": "Failed to load the server watch-folder status.",
    "settings.emailInbox": "Email inbox",
    "settings.emailInboxDescription": "A dedicated mailbox the server polls; attachments become documents. Distinct from the watch folders, which read directories.",
    "settings.emailInboxStatusFailed": "The email inbox status could not be loaded.",
    "settings.emailInboxPollFailed": "The poll could not be queued.",
    "settings.pollNow": "Poll now",
    "settings.lastPoll": "Last poll",
    "settings.neverPolled": "never",
    "settings.emailImported": "Imported",
    "settings.emailSkipped": "Skipped",
    "settings.emailRejected": "Rejected",
    "settings.recentRejections": "Recent rejections",
    "settings.lastScan": "Last scan",
    "settings.lastImport": "Last import",
    "settings.neverScanned": "Never",
    "settings.path": "Path",
    "settings.imported": "Imported",
    "settings.duplicates": "Duplicates",
    "settings.unsupported": "Unsupported",
    "settings.failures": "Failures",
    "settings.planned": "Planned",
    "settings.total": "Total",
    "settings.currentScanResults": "Current scan results",
    "settings.itemOne": "item",
    "settings.itemOther": "items",
    "settings.reason": "Reason",
    "settings.destination": "Destination",
    "settings.openDocument": "Open document",
    "settings.inspectExtractedFields": "Inspect extracted fields",
    "settings.currentScanIssues": "Current scan issues",
    "settings.code": "Code",
    "settings.recentScans": "Recent scans",
    "settings.liveScan": "Live scan",
    "settings.failedToScanWatchFolder": "Failed to scan watch folder.",
    "settings.failedToLoadScanResultDetails": "Failed to load scan result details",
    "settings.failedToExportArchive": "Failed to export archive",
    "settings.failedToImportArchive": "Failed to import archive",
    "settings.failedToFetchStatus": "Failed to fetch status",
    "settings.processingActivity": "Processing Activity",
    "settings.processingActivityDescription": "Queue depths, document status breakdown, and recent jobs",
    "settings.loadingProcessingStatus": "Loading processing status...",
    "settings.failedToLoadProcessingStatus": "Failed to load processing status.",
    "settings.ocrQueue": "OCR Queue",
    "settings.embedQueue": "Embed Queue",
    "settings.totalDocs": "Total Docs",
    "settings.documentsByStatus": "Documents by Status",
    "settings.recentJobs": "Recent Jobs",
    "settings.noProcessingJobs": "No processing jobs yet.",
    "settings.loadingExtractedFields": "Loading extracted fields...",
    "settings.failedToLoadExtractedFields": "Failed to load extracted fields.",
    "settings.noExtractedFieldsYet": "No extracted fields available yet.",
    "settings.keyFieldExtractionUnavailable": "Key field extraction is not available for this document yet.",
    "settings.foundValues": "Found values",
    "settings.noKeyFieldsFound": "No key fields found yet.",
    "settings.missingKeyFields": "Missing key fields",
    "settings.noneMissing": "None missing.",
    "settings.confidence": "Confidence",
    "settings.threshold": "Threshold",
    "settings.secondsAgo": "s ago",
    "settings.minutesAgo": "m ago",
    "settings.hoursAgo": "h ago",
    "settings.aiProviders": "AI & Providers",
    "settings.aiProvidersDescription": "Configured AI providers for chat, embeddings, and document parsing",
    "settings.loadingProviderConfiguration": "Loading provider configuration...",
    "settings.unableToLoadProviderConfiguration": "Unable to load provider configuration",
    "settings.chatModel": "Chat Model",
    "settings.active": "active",
    "settings.noChatProviderConfigured": "No chat provider configured. Set `ACTIVE_CHAT_PROVIDER` with matching provider credentials, or configure any supported chat provider key.",
    "settings.chatProviders": "Chat Providers",
    "settings.configured": "configured",
    "settings.notConfigured": "not configured",
    "settings.embeddingProviders": "Embedding Providers",
    "settings.available": "available",
    "settings.parseProviders": "Parse Providers",
    "settings.fallback": "fallback",
    "settings.processingMode": "Processing Mode",
    "settings.pendingReview": "Pending Review",
    "settings.failedToFetchHealth": "Failed to fetch health",
    "settings.failedToFetchProviders": "Failed to fetch providers",
    "settings.failedToFetchReadiness": "Failed to fetch readiness",
    "settings.systemHealth": "System Health",
    "settings.systemHealthDescription": "Server status and readiness checks",
    "settings.checkingHealth": "Checking health...",
    "settings.unableToReachServer": "Unable to reach server",
    "settings.server": "Server",
    "settings.runningReadinessChecks": "Running readiness checks...",
    "settings.readinessChecks": "Readiness Checks",
    "settings.ok": "ok",
    "settings.fail": "fail",
    "import.title": "Import documents",
    "import.subtitle": "Files are OCR'd and classified locally. PDF, JPEG, PNG, TIFF, HEIC.",
    "import.dropHere": "Drop files here or",
    "import.browse": "browse",
    "import.watchNote": "The watch folder",
    "import.watchNoteTail": "imports automatically.",
    "import.queue": "Queue",
    "import.processing": "Processing",
    "import.done": "Done",
    "import.duplicate": "Duplicate",
    "import.failed": "Failed",
    "import.embeddingFailed": "Indexing for search failed",
    "import.unsupportedFormat": "Unsupported file type. Use PDF, JPEG, PNG, TIFF, or HEIC.",
    "import.oversized": "The file exceeds the desktop import limit of 64 MiB.",
    "import.review": "Review",
    "import.retry": "Retry",
    "import.clearFinished": "Clear finished",
    "import.cancelAll": "Cancel all",
    "import.stageUpload": "Upload",
    "import.stageOcr": "OCR",
    "import.stageExtract": "Extract",
    "import.stageEmbed": "Embed",
    "import.filedAs": "Filed as",
    "import.alreadyInArchive": "Already in archive",
    "import.pages": "pages",
    "import.page": "page",
    "import.lastScan": "last scan",
    "import.pickedUpToday": "picked up today",
    "upload.remove": "Remove",
    "upload.titleOverrideOptional": "Title override (optional)",
    "upload.autoDetectedFromContent": "Auto-detected from content",
    "upload.clearAll": "Clear all",
    "upload.uploading": "Uploading...",
    "upload.file": "file",
    "upload.files": "files",
    "upload.complete": "Upload complete",
    "upload.documentWas": "document was",
    "upload.documentsWere": "documents were",
    "upload.uploadedSuccessfully": "uploaded successfully",
    "upload.failed": "failed",
    "upload.viewDocuments": "View documents",
    "upload.uploadMore": "Upload more",
    "today.title": "Today",
    "today.due": "Due",
    "today.task": "Task",
    "today.openTasks": "Open tasks",
    "today.overdue": "Overdue",
    "today.thisMonth": "This month",
    "today.invoices": "Invoices",
    "today.addFilter": "+ Filter",
    "today.sortedBy": "Sorted by",
    "today.dueDate": "due date",
    "today.openCount": "open",
    "today.nothingDue": "Nothing needs you right now",
    "today.selectPrompt": "Select a task to see the document",
    "today.extractedFields": "Extracted fields",
    "today.needsReview": "Needs review",
    "today.confirmAndFile": "Confirm and file",
    "today.openDocument": "Open document",
    "today.openHint": "open",
    "today.confirmHint": "confirm",
    "today.nextHint": "next",
    "today.issueDate": "Issue date",
    "today.reference": "Reference",
    "today.documentType": "Document type",
    "today.previewUnavailable": "No preview available",
    "timeline.monthError": "Could not load this month.",
    "filters.title": "Filters",
    "filters.clear": "Clear",
    "filters.clearAll": "Clear all",
    "filters.status": "Status",
    "filters.year": "Year",
    "filters.type": "Type",
    "filters.correspondent": "Correspondent",
    "filters.tag": "Tag",
    "filters.category": "Category",
    "filters.uncategorized": "Uncategorized",
    "groups.byCorrespondents": "Correspondents",
    "groups.byCategories": "Categories",
    "groups.categoriesCaption": "Life domains, sized by document count. Click a block to open its documents.",
    "filters.date": "Date",
    "filters.dateFrom": "From",
    "filters.dateTo": "To",
    "filters.amount": "Amount",
    "filters.min": "Min",
    "filters.max": "Max",
    "filters.searchPlaceholder": "Filter…",
    "filters.noMatches": "No matches",
    "filters.chipSearch": "Search",
    "groups.empty": "No correspondents match the current filters.",
    "groups.groupedBy": "Grouped by correspondent",
    "groups.caption": "Block size is document count.",
    "timeline.empty": "No dated documents match the current filters.",
    "timeline.emptyMonth": "No documents in this month.",
    "timeline.loadingMonth": "Loading month",
    "timeline.unpaid": "unpaid",
    "timeline.caption": "Bar length is document count; the amber marker flags months with unpaid deadlines.",
    "documentDetail.needsReview": "Needs review",
    "documentDetail.original": "Original",
    "documentDetail.searchablePdf": "Searchable PDF",
    "documentDetail.confirm": "Confirm",
    "documentDetail.fields": "Fields",
    "documentDetail.removeTag": "Remove tag",
    "documentDetail.addTag": "Add tag…",
    "documentDetail.searchCorrespondent": "Search or add…",
    "documentDetail.fieldLocked": "field locked",
    "documentDetail.fieldsLocked": "fields locked",
    "documentDetail.moreFields": "More fields",
    "documentDetail.whyReview": "Why it needs review",
    "documentDetail.processing": "Processing",
    "documentDetail.parseProvider": "Parse provider",
    "documentDetail.embedding": "Embedding",
    "documentDetail.pages": "Pages",
    "documentDetail.chunks": "Chunks",
    "documentDetail.discard": "Discard",
    "documentDetail.page": "Page",
    "documentDetail.zoomIn": "Zoom in",
    "documentDetail.zoomOut": "Zoom out",
    "documentDetail.qa": "Q&A",
    "omnibar.placeholder": "Search, ask, or jump to…",
    "omnibar.sectionAsk": "Ask the archive",
    "omnibar.sectionDocuments": "Documents",
    "omnibar.sectionActions": "Actions",
    "omnibar.sectionJump": "Jump to",
    "omnibar.goToday": "Today",
    "omnibar.goDocuments": "Documents",
    "omnibar.goTaxes": "Taxes",
    "omnibar.goReview": "Review queue",
    "omnibar.goImport": "Import files",
    "omnibar.goSettings": "Settings",
    "omnibar.kindCorrespondent": "correspondent",
    "omnibar.kindType": "type",
    "omnibar.kindTag": "tag",
    "omnibar.footerNavigate": "navigate",
    "omnibar.footerOpen": "open",
    "omnibar.footerAsk": "ask",
    "omnibar.footerCommands": "commands",
    "settingsNav.general": "General",
    "settingsNav.taxonomy": "Tags & taxonomy",
    "settingsNav.providers": "AI providers",
    "documents.reprocess": "Reprocess",
    "documents.date": "Date",
    "documents.selectAll": "Select all",
    "documents.flagReview": "review",
    "documents.flagFailed": "failed",
    "documents.flagUnfiled": "unfiled",
    "documents.selected": "selected",
    "documents.bulkTag": "Tag",
    "documents.bulkSetType": "Set type",
    "documents.bulkTagTitle": "Tag {count} documents",
    "documents.bulkTagDescription": "Add or remove one tag on every selected document. Other tags stay untouched.",
    "documents.bulkTagAdd": "Add tag",
    "documents.bulkTagRemove": "Remove tag",
    "documents.bulkPickTag": "Pick a tag…",
    "documents.bulkTypeTitle": "Set the type of {count} documents",
    "documents.bulkTypeDescription": "Every selected document gets this document type.",
    "documents.bulkTypeNone": "No type (unfiled)",
    "documents.bulkApply": "Apply",
    "documents.bulkCancel": "Cancel",
    "documents.bulkPartialFailure": "{count} documents could not be updated and stay selected — retry applies to only those.",
    "documents.bulkExport": "Export",
    "documents.bulkDelete": "Delete",
    "documents.clearSelection": "Clear",
    "dashboard.noTasksInView": "No tasks in view",
    "dashboard.correspondent": "Correspondent",
    "dashboard.document": "Document",
    "dashboard.whatToDo": "What to do",
    "dashboard.amount": "Amount",
    "dashboard.deadline": "Deadline",
    "dashboard.action": "Action",
    "dashboard.unfiled": "Unfiled",
    "dashboard.documentFallback": "Document",
    "dashboard.overdueDays": "d overdue",
    "dashboard.daysLeft": "d left",
    "dashboard.saving": "Saving...",
    "dashboard.done": "Done",
    "dashboard.failedToCompleteTask": "Failed to complete task",
    "dashboard.loadingAtlas": "Loading…",
    "dashboard.failedToLoadInsights": "Failed to load dashboard insights. Please try again.",
    "dashboard.retry": "Retry",
    "dashboard.pendingReview": "Pending Review",
    "documentDetail.loadDoc": "Failed to load document",
    "documentDetail.loadText": "Failed to load document text",
    "documentDetail.loadHistory": "Failed to load document history",
    "documentDetail.backToDocuments": "Back to Documents",
    "documentDetail.notFound": "Document not found",
    "documentDetail.returnToDocuments": "Return to Documents",
    "documentDetail.documents": "Documents",
    "documentDetail.pendingReview": "Pending Review",
    "documentDetail.reviewResolved": "Review Resolved",
    "documentDetail.preview": "Preview",
    "documentDetail.ocrText": "OCR Text",
    "documentDetail.intelligence": "Intelligence",
    "documentDetail.details": "Details",
    "documentDetail.history": "History",
    "documentDetail.previewUnavailable": "Preview not available",
    "documentDetail.downloadFile": "Download File",
    "documentDetail.loadPreviewFailed": "Failed to load document preview.",
    "documentDetail.loadDocumentTextFailed": "Failed to load document text.",
    "documentDetail.noOcr": "No OCR text available for this document.",
    "documentDetail.documentPreviewTitle": "Document Preview",
    "documentDetail.loadingContent": "Loading content...",
    "documentDetail.browserNoVideo": "Your browser does not support video playback.",
    "documentDetail.browserNoAudio": "Your browser does not support audio playback.",
    "documentDetail.unsupportedPreviewPrefix": "This file type",
    "documentDetail.unsupportedPreviewSuffix": "can't be previewed in the browser. Download the file to view it.",
    "documentDetail.failedToLoadTags": "Failed to load tags",
    "documentDetail.failedToLoadCorrespondents": "Failed to load correspondents",
    "documentDetail.failedToLoadDocumentTypes": "Failed to load document types",
    "documentDetail.failedToLoadDocumentPreview": "Failed to load document preview",
    "documentDetail.failedToFetchProviders": "Failed to fetch providers",
    "documentDetail.failedToUpdateDocument": "Failed to update document",
    "documentDetail.generatedSummary": "Generated Summary",
    "documentDetail.summaryGenerating": "Generating…",
    "documentDetail.summaryRegenerate": "Regenerate",
    "documentDetail.summaryFailed": "The summary could not be generated.",
    "documentDetail.summaryStreamEnded": "The archive ended the summary stream unexpectedly.",
    "documentDetail.titleCandidate": "Title candidate",
    "documentDetail.provider": "Provider",
    "documentDetail.typeSpecificFields": "Type-specific Fields",
    "documentDetail.noExtractedFields": "No extracted fields available.",
    "documentDetail.source": "Source:",
    "documentDetail.arrivedByEmail": "Arrived by email",
    "documentDetail.location": "Location:",
    "documentDetail.pageWord": "Page",
    "documentDetail.lineWord": "line",
    "documentDetail.taggingCorrespondent": "Tagging & Correspondent",
    "documentDetail.correspondent": "Correspondent",
    "documentDetail.strategy": "Strategy",
    "documentDetail.validation": "Validation",
    "documentDetail.warnings": "Warnings",
    "documentDetail.errors": "Errors",
    "documentDetail.runId": "Run ID",
    "documentDetail.providerOrder": "Provider order",
    "documentDetail.documentHistory": "Document History",
    "documentDetail.noAuditEvents": "No audit events recorded for this document yet.",
    "documentDetail.metadata": "Metadata",
    "documentDetail.edit": "Edit",
    "documentDetail.save": "Save",
    "documentDetail.failedToSaveChanges": "Failed to save changes.",
    "documentDetail.savingWillLock": "Saving will lock",
    "documentDetail.lockedFieldsSticky": "Already locked fields stay overridden until you clear them.",
    "documentDetail.changedFieldsSticky": "Only the fields you change will become sticky manual overrides.",
    "documentDetail.title": "Title",
    "documentDetail.selectCorrespondent": "Select correspondent",
    "documentDetail.noCorrespondent": "No correspondent",
    "documentDetail.addNewCorrespondent": "Add a new correspondent",
    "documentDetail.add": "Add",
    "documentDetail.createCorrespondentHelp": "Create a new correspondent here if it is not in the list.",
    "documentDetail.failedToCreateCorrespondent": "Failed to create correspondent.",
    "documentDetail.savingWillLockField": "Saving will lock this field.",
    "documentDetail.unknown": "Unknown",
    "documentDetail.documentType": "Document Type",
    "documentDetail.selectDocumentType": "Select document type",
    "documentDetail.noDocumentType": "No document type",
    "documentDetail.unclassified": "Unclassified",
    "documentDetail.issueDate": "Issue Date",
    "documentDetail.currency": "Currency",
    "documentDetail.unlock": "Unlock",
    "documentDetail.documentIntelligence": "Document Intelligence",
    "documentDetail.noAgentIntelligence": "No agent intelligence available for this document yet.",
    "documentDetail.routing": "Routing",
    "documentDetail.type": "Type:",
    "documentDetail.subtype": "Subtype:",
    "documentDetail.model": "Model:",
    "documentDetail.pipeline": "Pipeline",
    "documentDetail.framework": "Framework",
    "documentDetail.status": "Status",
    "documentDetail.system": "System",
    "documentDetail.noTags": "No tags",
    "documentDetail.taxonomyOptionsLoadFailed": "Failed to load taxonomy options for manual overrides.",
    "documentDetail.manualOverrides": "Manual Overrides",
    "documentDetail.none": "None",
    "documentDetail.removed": "Removed",
    "documentDetail.lockedField": "field locked",
    "documentDetail.lockedFields": "fields locked",
    "documentDetail.stickyOverrideHint": "Edits to supported fields create sticky manual overrides that survive reprocessing.",
    "documentDetail.clear": "Clear",
    "documentDetail.failedToClearOverride": "Failed to clear manual override.",
    "documentDetail.confidence": "Confidence",
    "documentDetail.processingStatus": "Processing Status",
    "documentDetail.embeddingStatus": "Embedding Status",
    "documentDetail.ocrProvider": "OCR Provider",
    "documentDetail.embeddingModel": "Embedding Model",
    "documentDetail.created": "Created",
    "documentDetail.processed": "Processed",
    "documentDetail.documentClass": "Document Class",
    "documentDetail.requiredFields": "Required Fields:",
    "documentDetail.missingFields": "Missing Fields:",
    "documentDetail.threshold": "threshold",
    "documentDetail.resolveReview": "Resolve Review",
    "documentDetail.requeue": "Requeue",
    "documentDetail.failedToResolveReview": "Failed to resolve review.",
    "documentDetail.failedToRequeue": "Failed to requeue document.",
    "documentDetail.actions": "Actions",
    "documentDetail.reprocessDocument": "Reprocess Document",
    "documentDetail.failedToReprocessDocument": "Failed to reprocess document.",
    "documentDetail.downloadOriginal": "Download Original",
    "documentDetail.downloadSearchable": "Download Searchable PDF",
    "documentDetail.downloadFailed": "The document could not be downloaded.",
    "documentDetail.deleteDocument": "Delete Document",
    "documentDetail.cannotDeleteWhileProcessing": "Documents cannot be deleted while processing is in progress.",
    "documentDetail.failedToDeleteDocument": "Failed to delete document.",
    "documentDetail.lastProcessingError": "Last Processing Error",
    "documentDetail.reprocessDialogTitle": "Reprocess Document",
    "documentDetail.reprocessDialogDescription": "Choose the OCR provider to use for reprocessing.",
    "documentDetail.selectProvider": "Select provider",
    "documentDetail.active": "active",
    "documentDetail.fallback": "fallback",
    "documentDetail.lastProcessedWith": "Last processed with:",
    "documentDetail.cancel": "Cancel",
    "documentDetail.reprocessing": "Reprocessing...",
    "documentDetail.reprocess": "Reprocess",
    "documentDetail.deleteDialogTitle": "Delete Document",
    "documentDetail.deleteDialogDescription": "This permanently deletes the document, its OCR output, embeddings, and generated files. This action cannot be undone.",
    "documentDetail.deleting": "Deleting...",
    "documentDetail.deletePermanently": "Delete Permanently",
    "documentDetail.dueDate": "Due Date",
    "documentDetail.expiryDate": "Expiry Date",
    "documentDetail.amount": "Amount",
    "documentDetail.referenceNumber": "Reference Number",
    "documentDetail.holderName": "Holder Name",
    "documentDetail.issuingAuthority": "Issuing Authority",
    "documentDetail.tags": "Tags",
    "documentDetail.filterTags": "Filter tags...",
    "documentDetail.selectedTags": "Selected tags",
    "documentDetail.searchAddTag": "Search to add an existing tag or create a new one.",
    "documentDetail.matchingTags": "Matching tags",
    "documentDetail.createTag": "Create tag",
    "documentDetail.savingWillLockAmountFields": "Saving will lock the amount fields you changed.",
    "documentDetail.savingWillLockTagSelection": "Saving will lock the tag selection.",
    "documentDetail.failedToCreateTag": "Failed to create tag.",
    "documentDetail.allMatchingTagsSelected": "All matching tags are already selected.",
    "documentDetail.noTagsMatchFilter": "No tags match the current filter.",
    "documentDetail.noTagsAvailable": "No tags available.",
    "documentDetail.askAboutDocument": "Ask about this document",
    "documentDetail.clearHistory": "Clear history",
    "documentDetail.referencedExcerpts": "Referenced excerpts",
    "documentDetail.searchingChunks": "Searching document chunks...",
    "documentDetail.failedToAnswer": "Failed to answer",
    "documentDetail.askQuestionPlaceholder": "Ask a question about this document...",
    "documentDetail.ask": "Ask",
  },
  de: {
    "timeline.showMore": "Mehr anzeigen ({shown} von {total})",
    "taxes.groupsHeading": "Nach Dokumententyp",
    "import.stepsTitle": "Was mit jeder Datei passiert",
    "import.stepEmbedHint": "Macht es durchsuchbar",
    "import.stepExtractHint": "Findet Absender, Daten und Beträge",
    "import.stepOcrHint": "Liest den Text, auch aus Scans",
    "import.stepUploadHint": "Sicher in deinem Archiv gespeichert",
    "import.dropHint": "Der Upload startet sofort.",
    "import.openOriginal": "Original öffnen",
    "omnibar.followUpMore": "Erzähl mir mehr über „{query}“",
    "omnibar.followUpSimilar": "Zeig mir ähnliche Dokumente vom Typ {name}",
    "omnibar.followUpFrom": "Welche anderen Dokumente sind von {name}?",
    "omnibar.suggestHighest": "Welche meiner Dokumente haben den höchsten Betrag?",
    "omnibar.suggestCompare": "Vergleiche Dokumente von {year} und {previous}",
    "omnibar.suggestTag": "Welche Dokumente haben das Tag „{name}“?",
    "omnibar.suggestType": "Zeig mir alle Dokumente vom Typ {name}",
    "omnibar.suggestTopics": "Was sind die wichtigsten Themen in den Dokumenten von {name}?",
    "omnibar.suggestSummarize": "Fass meine Dokumente von {name} zusammen",
    "omnibar.suggestDeadlines": "Welche Fristen stehen diesen Monat an?",
    "omnibar.suggestOverdue": "Welche Dokumente sind überfällig und brauchen meine Aufmerksamkeit?",
    "omnibar.page": "Seite {page}",
    "omnibar.noTextDetail": "Für dieses Dokument gibt es keinen Text zur Vorschau.",
    "omnibar.noTextTitle": "Kein Text verfügbar",
    "omnibar.documentFailed": "Dokument konnte nicht geladen werden",
    "omnibar.openDocument": "Dokument öffnen",
    "omnibar.backToResults": "Zurück zu den Ergebnissen",
    "omnibar.allSources": "Alle Quellen",
    "omnibar.answer": "Antwort",
    "omnibar.followUp": "Weiterfragen",
    "omnibar.matchingDocuments": "Passende Dokumente",
    "omnibar.pageAbbrev": "S.",
    "omnibar.usedSourcesMany": "{count} Quellen verwendet",
    "omnibar.usedSourcesOne": "1 Quelle verwendet",
    "omnibar.insufficient": "Dein Archiv enthält nicht genug Belege, um diese Frage sicher zu beantworten.",
    "omnibar.searchedMany": "Archiv durchsucht, {count} Treffer",
    "omnibar.searchedOne": "Archiv durchsucht, 1 Treffer",
    "omnibar.searching": "Dein Archiv wird durchsucht…",
    "omnibar.retry": "Erneut versuchen",
    "omnibar.tryRephrasing": "Versuch, deine Frage anders zu formulieren.",
    "omnibar.retrievalFailed": "Archivabfrage fehlgeschlagen",
    "omnibar.openFullSearch": "Vollständige Suche öffnen",
    "omnibar.noMatches": "Dazu passt nichts.",
    "omnibar.close": "Schließen",
    "omnibar.clear": "Leeren",
    "omnibar.sectionRecent": "Zuletzt",
    "omnibar.description": "Durchsuche dein Archiv, stell ihm eine Frage oder spring zu einer Seite.",
    "omnibar.title": "Suchen und fragen",
    "documentDetail.copyAnswer": "Antwort kopieren",
    "documentDetail.qaFurtherMatches": "Weitere Treffer",
    "documentDetail.qaStarterAction": "Was muss ich zahlen oder tun?",
    "documentDetail.qaStarterDates": "Welche Termine sind hier wichtig?",
    "documentDetail.qaStarterSummary": "Fasse die wichtigsten Punkte zusammen",
    "documentDetail.qaEmptyBody": "Antworten stützen sich nur auf dieses Dokument und zeigen dir die passenden Stellen.",
    "documentDetail.qaStreamEnded": "Das Archiv hat den Antwort-Stream unerwartet beendet.",
    "documentDetail.noValidationIssues": "Keine Probleme gefunden.",
    "documentDetail.retry": "Erneut versuchen",
    "documentDetail.rawMetadata": "Rohdaten",
    "documentDetail.nextPage": "Nächste Seite",
    "documentDetail.previousPage": "Vorherige Seite",
    "documentDetail.statusFailed": "Fehlgeschlagen",
    "documentDetail.statusQueued": "In Warteschlange",
    "documentDetail.statusReady": "Fertig",
    "documentDetail.download": "Herunterladen",
    "documentDetail.moreActions": "Weitere Aktionen",
    "dossier.documentsError": "Die Dokumentenliste dieses Absenders konnte nicht geladen werden.",
    "dossier.loadingDocuments": "Dokumente des Absenders werden geladen",
    "dossier.openInExplorer": "Im Explorer öffnen",
    "dossier.documentsFrom": "Dokumente von {name}",
    "dossier.noSummary": "Noch keine Zusammenfassung verfügbar.",
    "dossier.summary": "Zusammenfassung",
    "dossier.noTypes": "Noch keine Dokumententypen.",
    "dossier.typeBreakdown": "Aufteilung nach Typ",
    "dossier.cancellation": "Kündigung",
    "dossier.renewal": "Verlängerung",
    "dossier.policyReferences": "Vertragsnummern",
    "dossier.insurance": "Versicherungsblick",
    "dossier.noTimeline": "Noch keine Meilensteine verfügbar.",
    "dossier.timeline": "Meilensteine",
    "dossier.noCurrentState": "Noch keine Fakten zum aktuellen Stand verfügbar.",
    "dossier.currentState": "Aktueller Stand",
    "dossier.activity": "Dokumente pro Monat",
    "dossier.noChanges": "Bisher wurden keine größeren Änderungen erkannt.",
    "dossier.changes": "Wichtige Änderungen",
    "dossier.noProvider": "Für Absender-Dossiers ist noch kein LLM-Anbieter konfiguriert.",
    "dossier.generating": "Das Dossier wird gerade erstellt. Diese Seite aktualisiert sich automatisch, sobald es fertig ist.",
    "dossier.unknownCategory": "Unbekannte Kategorie",
    "dossier.overview": "Überblick über die Beziehung",
    "dossier.undated": "Ohne Datum",
    "dossier.notAvailable": "k. A.",
    "dossier.topType": "Häufigster Typ",
    "dossier.latestType": "Letzter Typ",
    "dossier.latestAmount": "Letzter Betrag",
    "dossier.latestPremium": "Letzter Beitrag",
    "dossier.metricChanges": "Erkannte Änderungen",
    "dossier.metricLastDocument": "Letztes Dokument",
    "dossier.metricDocuments": "Dokumente",
    "dossier.description": "Ein lebendiges Dossier zu dieser Beziehung: Überblick, erkannte Änderungen, Meilensteine, fachliche Signale und die zugehörigen Dokumente.",
    "dossier.back": "Zurück zur Übersicht",
    "dossier.loadError": "Die Einblicke zu diesem Absender konnten nicht geladen werden.",
    "dossier.loading": "Absender-Dossier wird geladen",
    "shared.correspondentUnresolved": "Absender ungeklärt",
    "shared.classificationAmbiguous": "Einordnung unklar",
    "shared.document": "Dokument",
    "shared.deselectDocument": "Auswahl von {title} aufheben",
    "shared.selectDocument": "{title} auswählen",
    "shared.selected": "Ausgewählt",
    "shared.select": "Auswählen",
    "shared.noDocuments": "Für die aktuelle Auswahl wurden keine Dokumente gefunden.",
    "shared.daysLeft": "noch {days} T.",
    "shared.daysOverdue": "{days} T. überfällig",
    "shared.open": "Offen",
    "shared.due": "fällig",
    "shared.noDeadlines": "Keine Fristen in Sicht",
    "shared.sparklineLabel": "Verlauf der monatlichen Aktivität",
    "shared.noActivity": "Noch keine monatliche Aktivität",
    "groups.loadError": "Die Gruppen konnten nicht geladen werden.",
    "groups.categoriesHint": "Lebensbereiche mit ihren wichtigsten Absendern. Klicke auf eine Karte, um ihre Dokumente zu öffnen.",
    "groups.correspondentsHint": "Der Balken zeigt den Anteil jedes Absenders an den Dokumenten. Klicke auf eine Karte, um sie zu öffnen.",
    "groups.groupBy": "Gruppieren nach",
    "documents.bulkFailed": "Die Änderung konnte nicht übernommen werden. Bitte versuche es noch einmal.",
    "documents.reprocessFailed": "Die ausgewählten Dokumente konnten nicht neu verarbeitet werden.",
    "documents.reprocessQueueing": "Wird eingeplant",
    "documents.reprocessDescription": "Die ausgewählten Dokumente werden erneut für OCR und Metadaten-Extraktion eingeplant. Manuelle Änderungen bleiben geschützt.",
    "documents.reprocessTitleMany": "{count} Dokumente neu verarbeiten?",
    "documents.reprocessTitleOne": "1 Dokument neu verarbeiten?",
    "documents.deleteFailed": "Mindestens ein Dokument konnte nicht gelöscht werden.",
    "documents.deleteNow": "Jetzt löschen",
    "documents.deleteDescription": "Das entfernt die ausgewählten Einträge sofort aus dem Archiv. Nutze das für einen sauberen Neuimport oder um offensichtliche Fehler gesammelt zu beseitigen.",
    "documents.deleteTitleMany": "{count} Dokumente löschen?",
    "documents.deleteTitleOne": "1 Dokument löschen?",
    "documents.queued": "In der Warteschlange",
    "documents.processing": "Wird verarbeitet",
    "documents.statusFailed": "Fehlgeschlagen",
    "documents.statusProcessing": "In Verarbeitung",
    "documents.statusPending": "Ausstehend",
    "documents.statusReady": "Bereit",
    "filters.done": "Fertig",
    "filters.remove": "Filter entfernen",
    "filters.sheetDescription": "Grenze die angezeigten Dokumente ein.",
    "auth.truthSourcesDetail": "Stell eine Frage, und jede Antwort verweist auf die Stelle, aus der sie stammt.",
    "filters.loadError": "Die Filter konnten nicht geladen werden.",
    "auth.truthSourcesTitle": "Antworten nennen ihre Quellen",
    "filters.hide": "Filter ausblenden",
    "auth.truthReadDetail": "OCR und Extraktion machen aus Scans durchsuchbaren Text, Daten und Beträge.",
    "filters.show": "Filter einblenden",
    "auth.truthReadTitle": "Es liest, was du ablegst",
    "explorer.timelineError": "Die Zeitachse konnte nicht geladen werden.",
    "auth.truthHostedDetail": "Archiv, Datenbank und Dateien liegen auf Hardware, die du kontrollierst.",
    "explorer.loadingTimeline": "Zeitachse wird geladen",
    "auth.truthHostedTitle": "Du betreibst es selbst",
    "explorer.empty": "Keine Dokumente passen zu den aktuellen Filtern.",
    "auth.brandHeadline": "Jedes Dokument sicher abgelegt, gelesen und bereit für deine Fragen.",
    "explorer.emptyTitle": "Keine Dokumente gefunden",
    "explorer.loadError": "Die Dokumente konnten nicht geladen werden.",
    "explorer.loadingDocuments": "Dokumente werden geladen",
    "explorer.showing": "{shown} von {total} angezeigt",
    "explorer.countCategories": "{count} Kategorien",
    "explorer.countCorrespondents": "{count} Korrespondenten",
    "explorer.countMany": "{count} Dokumente",
    "explorer.countOne": "1 Dokument",
    "explorer.viewGroups": "Gruppen",
    "explorer.viewTimeline": "Zeitachse",
    "explorer.viewList": "Liste",
    "explorer.viewLabel": "Ansicht",
    "explorer.searchPlaceholder": "Titel, Textstellen oder Begriffe im Archiv suchen",
    "twoFactor.requestFailed": "Anfrage fehlgeschlagen",
    "twoFactor.disableFailed": "Zwei-Faktor konnte nicht deaktiviert werden",
    "twoFactor.invalidCode": "Ungültiger Authentifizierungscode",
    "twoFactor.startFailed": "Die Einrichtung konnte nicht gestartet werden",
    "twoFactor.copied": "Kopiert",
    "twoFactor.copyCodes": "Codes kopieren",
    "twoFactor.recoveryOnce": "Diese Codes werden nur einmal angezeigt.",
    "twoFactor.recoveryDescription": "Bewahre sie sicher auf. Jeder Code funktioniert einmal und lässt dich anmelden, wenn du keinen Zugriff mehr auf deinen Authenticator hast.",
    "twoFactor.recoveryTitle": "Speichere deine Wiederherstellungscodes",
    "twoFactor.confirmEnable": "Bestätigen und aktivieren",
    "twoFactor.codeLabel": "6-stelliger Code",
    "twoFactor.manualSecret": "Oder gib dieses Geheimnis von Hand ein",
    "twoFactor.qrAlt": "TOTP-QR-Code",
    "twoFactor.setupDescription": "Scanne den QR-Code mit deiner Authenticator-App und gib dann den 6-stelligen Code zur Bestätigung ein.",
    "twoFactor.setupTitle": "Zwei-Faktor-Authentifizierung einrichten",
    "twoFactor.authCode": "Authentifizierungscode",
    "twoFactor.password": "Passwort",
    "twoFactor.disableDescription": "Bestätige mit deinem Passwort und einem aktuellen Code (oder einem Wiederherstellungscode).",
    "twoFactor.disableTitle": "Zwei-Faktor-Authentifizierung deaktivieren",
    "twoFactor.disable": "Deaktivieren",
    "twoFactor.enable": "Aktivieren",
    "twoFactor.disabledHint": "Füge einen zweiten Faktor für stärkeren Schutz hinzu.",
    "twoFactor.enabledHint": "Die Zwei-Faktor-Authentifizierung ist für dein Konto aktiv.",
    "twoFactor.disabled": "Inaktiv",
    "twoFactor.enabled": "Aktiv",
    "twoFactor.description": "Schütze dein Konto zusätzlich zum Passwort mit einem zeitbasierten Einmalcode (TOTP) aus einer Authenticator-App.",
    "twoFactor.title": "Zwei-Faktor-Authentifizierung",
    "settings.snapshotSection": "Schnappschuss",
    "settings.sources": "Eingehende Dokumente",
    "settings.importModeMerge": "Zusammenführen",
    "settings.importMode": "Importmodus",
    "settings.deleteTokenDescription": "Alles, was es nutzt, verliert sofort den Zugriff. Das lässt sich nicht rückgängig machen.",
    "settings.deleteTokenTitle": "Dieses Token löschen?",
    "settings.noApiTokensHint": "Erstelle ein Token, damit Skripte und andere Werkzeuge auf dein Archiv zugreifen können.",
    "settings.aiChatLanguageHint": "Die Sprache der Antworten, wenn du dein Archiv etwas fragst.",
    "settings.aiProcessingLanguageHint": "Zusammenfassungen und Metadaten, die die KI für neue Dokumente schreibt.",
    "settings.uiLanguageHint": "Menüs, Beschriftungen und Meldungen in dieser App.",
    "settings.copy": "Kopieren",
    "settings.retry": "Erneut versuchen",
    "settingsNav.providersDescription": "Was dein Archiv liest, indexiert und Fragen beantwortet. Anbieter werden in der Umgebung des Servers festgelegt.",
    "settingsNav.taxonomyDescription": "Räume die Tags, Korrespondenten, Typen und Kategorien auf, unter denen deine Dokumente abgelegt sind.",
    "settingsNav.generalDescription": "Sprache, Archiv-Portabilität und der Zustand dieses Servers.",
    "today.summary.openOnly": "{open} offen, nichts davon überfällig.",
    "today.summary.open": "{open} offen, davon {overdue} überfällig.",
    "today.summary.allClear": "Dein Archiv ist in Ordnung. Nichts wartet auf dich.",
    "today.greeting.evening": "Guten Abend",
    "today.greeting.afternoon": "Guten Tag",
    "today.greeting.morning": "Guten Morgen",
    "root.loading": "Wird geladen...",
    "root.nav.today": "Heute",
    "root.nav.chat": "Chat",
    "root.nav.import": "Import",
    "root.nav.profile": "Profil",
    "root.search.placeholder": "Das Archiv fragen",
    "root.offlineReadOnly":
      "Offline-Kopie — nur Lesen. Änderungen, Importe und KI-Antworten sind erst wieder möglich, wenn das Archiv erreichbar ist.",
    "offline.uploadDisabled":
      "Der Import benötigt eine aktive Archivverbindung. Dieses Archiv ist schreibgeschützt aus der Offline-Kopie geöffnet.",
    "offline.askDisabled": "KI-Antworten benötigen eine aktive Archivverbindung.",
    "root.theme.toggle": "Design wechseln",
    "root.nav.dashboard": "Dashboard",
    "root.nav.documents": "Dokumente",
    "root.nav.review": "Prüfung",
    "root.nav.taxes": "Steuern",
    "taxes.eyebrow": "Steuerjahr",
    "taxes.title": "Steuerjahr {year}",
    "taxes.description":
      "Alles, was zu diesem Steuerjahr gehört, gruppiert wie ein Steuerberater denkt. Die Zugehörigkeit folgt dem Steuer-Tag und den Steuer-Dokumenttypen — entferne das Tag an einem Dokument, um es herauszunehmen.",
    "taxes.yearPicker": "Jahr",
    "taxes.loading": "Steuerjahr wird geladen",
    "taxes.error": "Das Steuerjahr konnte nicht geladen werden.",
    "taxes.retry": "Erneut versuchen",
    "taxes.empty": "Im Steuerjahr {year} ist noch nichts abgelegt. Dokumente gehören über das Steuer-Tag oder einen Steuer-Dokumenttyp dazu.",
    "taxes.unfiled": "Ohne Typ",
    "taxes.metricDocuments": "Dokumente",
    "taxes.metricTotal": "Summe ({currency})",
    "taxes.metricUnsummed": "Ohne Betrag",
    "taxes.groupUnsummed": "{count} ohne Betrag",
    "taxes.openInExplorer": "Im Explorer öffnen",
    "taxes.noAmount": "Kein Betrag",
    "taxes.viaTag": "Tag",
    "taxes.viaType": "Typ",
    "taxes.viaBoth": "Tag + Typ",
    "taxes.viaTagHint": "Enthalten, weil es das Steuer-Tag trägt. Entferne das Tag am Dokument, um es aus dem Jahr zu nehmen.",
    "taxes.viaTypeHint": "Enthalten, weil der Dokumenttyp steuerrelevant ist.",
    "taxes.export": "Jahr exportieren",
    "taxes.exporting": "Exportiere…",
    "taxes.exportFailed": "Export fehlgeschlagen. Bitte erneut versuchen.",
    "root.nav.search": "Suche",
    "root.nav.upload": "Hochladen",
    "root.nav.settings": "Einstellungen",
    "root.nav.logout": "Abmelden",
    "root.menu.open": "Menü öffnen",
    "root.menu.close": "Menü schließen",
    "login.description": "Melde dich bei deinem Dokumentenarchiv an",
    "login.email": "E-Mail",
    "login.password": "Passwort",
    "login.signIn": "Anmelden",
    "login.signingIn": "Anmeldung läuft...",
    "login.needSetup": "Noch nicht eingerichtet?",
    "login.goToSetup": "Zur Einrichtung",
    "setup.title": "Konto erstellen",
    "setup.description": "Richte das erste Owner-Konto für dein OpenKeep-Archiv ein",
    "setup.displayName": "Anzeigename",
    "setup.yourName": "Dein Name",
    "setup.email": "E-Mail",
    "setup.password": "Passwort",
    "setup.passwordMin": "Mindestens 12 Zeichen",
    "setup.confirmPassword": "Passwort bestätigen",
    "setup.createAccount": "Konto erstellen",
    "setup.creatingAccount": "Konto wird erstellt...",
    "setup.alreadySetup": "Bereits eingerichtet?",
    "setup.signIn": "Anmelden",
    "setup.errorPasswordLength": "Das Passwort muss mindestens 12 Zeichen lang sein",
    "setup.errorPasswordsMatch": "Die Passworte stimmen nicht uberein",
    "settings.title": "Einstellungen",
    "settings.subtitle": "Verwalte dein Konto und die Systemkonfiguration",
    "settings.userProfile": "Benutzerprofil",
    "settings.accountInfo": "Deine Kontoinformationen",
    "settings.displayName": "Anzeigename",
    "settings.email": "E-Mail",
    "settings.role": "Rolle",
    "settings.owner": "Owner",
    "settings.user": "Benutzer",
    "settings.languagePreferences": "Spracheinstellungen",
    "settings.languagePreferencesDescription": "Wähle die App-Sprache und wie die KI verarbeiten und antworten soll.",
    "settings.uiLanguage": "App-Sprache",
    "settings.aiProcessingLanguage": "KI-Verarbeitungssprache",
    "settings.aiChatLanguage": "Antwortsprache der KI im Chat",
    "settings.english": "Englisch",
    "settings.german": "Deutsch",
    "settings.saving": "Wird gespeichert...",
    "settings.savePreferences": "Einstellungen speichern",
    "settings.emailDigest": "Täglicher Fristen-Digest per E-Mail",
    "settings.emailDigestDescription": "Eine E-Mail pro Tag mit überfälligen, heute fälligen und anstehenden Fristen. Setzt konfiguriertes SMTP auf dem Server voraus.",
    "settings.preferencesSaved": "Einstellungen gespeichert.",
    "settings.preferencesSaveFailed": "Einstellungen konnten nicht gespeichert werden.",
    "settings.unknown": "Unbekannt",
    "settings.failedToFetchTokens": "Token konnten nicht geladen werden",
    "settings.failedToCreateToken": "Token konnte nicht erstellt werden",
    "settings.failedToDeleteToken": "Token konnte nicht gelöscht werden",
    "settings.apiTokensTitle": "API-Token",
    "settings.apiTokensDescription": "Verwalte API-Token für den programmatischen Zugriff",
    "settings.createToken": "Token erstellen",
    "settings.tokenCreated": "Token erstellt",
    "settings.tokenCreatedDescription": "Kopiere dieses Token jetzt. Es wird nicht erneut angezeigt.",
    "settings.tokenShownOnce": "Dieses Token wird nur einmal angezeigt. Bewahre es sicher auf.",
    "settings.done": "Fertig",
    "settings.createApiToken": "API-Token erstellen",
    "settings.createApiTokenDescription": "Erstelle ein neues Token für den API-Zugriff",
    "settings.name": "Name",
    "settings.expiryOptional": "Ablaufdatum (optional)",
    "settings.createTokenFailed": "Token konnte nicht erstellt werden. Bitte versuche es erneut.",
    "settings.cancel": "Abbrechen",
    "settings.creating": "Wird erstellt...",
    "settings.create": "Erstellen",
    "settings.loadTokensFailed": "Token konnten nicht geladen werden.",
    "settings.noApiTokens": "Noch keine API-Token erstellt",
    "settings.lastUsed": "Zuletzt verwendet",
    "settings.neverUsed": "Nie verwendet",
    "settings.expires": "Läuft ab",
    "settings.noExpiry": "Kein Ablaufdatum",
    "settings.delete": "Löschen",
    "settings.deleteConfirm": "Löschen?",
    "settings.yes": "Ja",
    "settings.no": "Nein",
    "settings.tokenNamePlaceholder": "z. B. CI/CD Pipeline",
    "settings.taxonomyManagement": "Taxonomie-Verwaltung",
    "settings.taxonomyManagementDescription": "Pflege KI-generierte Bezeichnungen für Tags, Korrespondenzen und Dokumenttypen.",
    "settings.tags": "Tags",
    "settings.tagsDescription": "Leichte Kategorien, die im gesamten Archiv verwendet werden.",
    "settings.correspondents": "Korrespondenzen",
    "settings.correspondentsDescription": "Organisationen und Personen, die als Absender oder Gegenparteien erkannt wurden.",
    "settings.documentTypes": "Dokumenttypen",
    "settings.documentTypesDescription": "Stabile Typbezeichnungen wie Rechnung, Vertrag oder Abrechnung.",
    "settings.failedToLoadTags": "Tags konnten nicht geladen werden",
    "settings.failedToLoadCategories": "Kategorien konnten nicht geladen werden.",
    "settings.failedToCreateCategory": "Die Kategorie konnte nicht angelegt werden.",
    "settings.failedToRenameCategory": "Die Kategorie konnte nicht umbenannt werden.",
    "settings.failedToDeleteCategory": "Die Kategorie konnte nicht gelöscht werden.",
    "settings.categoriesNoMerge": "Kategorien lassen sich nicht zusammenführen.",
    "dossier.category": "Kategorie",
    "dossier.categoryNone": "Keine Kategorie",
    "dossier.categorySetByYou": "von dir gesetzt",
    "dossier.categoryAutomatic": "automatisch zugeordnet",
    "dossier.categoryFailed": "Die Kategorie konnte nicht geändert werden.",
    "settings.failedToLoadCorrespondents": "Korrespondenzen konnten nicht geladen werden",
    "settings.failedToLoadDocumentTypes": "Dokumenttypen konnten nicht geladen werden",
    "settings.failedToCreateTag": "Tag konnte nicht erstellt werden",
    "settings.failedToCreateCorrespondent": "Korrespondenz konnte nicht erstellt werden",
    "settings.failedToCreateDocumentType": "Dokumenttyp konnte nicht erstellt werden",
    "settings.failedToUpdateTag": "Tag konnte nicht aktualisiert werden",
    "settings.failedToUpdateCorrespondent": "Korrespondenz konnte nicht aktualisiert werden",
    "settings.failedToUpdateDocumentType": "Dokumenttyp konnte nicht aktualisiert werden",
    "settings.failedToDeleteTag": "Tag konnte nicht gelöscht werden",
    "settings.failedToDeleteCorrespondent": "Korrespondenz konnte nicht gelöscht werden",
    "settings.failedToDeleteDocumentType": "Dokumenttyp konnte nicht gelöscht werden",
    "settings.failedToMergeTag": "Tag konnte nicht zusammengefuhrt werden",
    "settings.failedToMergeCorrespondent": "Korrespondenz konnte nicht zusammengefuhrt werden",
    "settings.failedToMergeDocumentType": "Dokumenttyp konnte nicht zusammengefuhrt werden",
    "settings.add": "Hinzufügen",
    "settings.save": "Speichern",
    "settings.edit": "Bearbeiten",
    "settings.merge": "Zusammenführen",
    "settings.nameSuffix": "Name",
    "settings.mergeInto": "Zusammenführen in",
    "settings.selectTarget": "Ziel auswählen",
    "settings.confirmMerge": "Zusammenführen bestätigen",
    "settings.createItemPlaceholder": "Name eingeben",
    "settings.createItemFailed": "Element konnte nicht erstellt werden.",
    "settings.loadItemsFailed": "Elemente konnten nicht geladen werden.",
    "settings.noItemsCreated": "Noch keine Elemente erstellt.",
    "settings.updateItemFailed": "Element konnte nicht aktualisiert werden.",
    "settings.archivePortability": "Archiv-Portabilität",
    "settings.archivePortabilityDescription": "Exportiere Schnappschüsse, stelle sie wieder her und starte die Watch-Folder-Verarbeitung.",
    "settings.exportSnapshot": "Schnappschuss exportieren",
    "settings.dryRunEnabled": "Testlauf aktiviert",
    "settings.dryRunDisabled": "Testlauf deaktiviert",
    "settings.scanWatchFolder": "Watch Folder scannen",
    "settings.exportArchiveFailed": "Archiv-Export fehlgeschlagen.",
    "settings.snapshotJson": "Schnappschuss-JSON",
    "settings.replace": "Ersetzen",
    "settings.replaceArchiveTitle": "Archiv ersetzen?",
    "settings.replaceArchiveDescription": "Der Schnappschuss ersetzt alles im Archiv. Dokumente, die er nicht enthält, werden gelöscht. Das lässt sich nicht rückgängig machen.",
    "settings.snapshotPlaceholder": "Exportiere einen Schnappschuss oder fuge hier einen für den Import ein",
    "settings.importSnapshot": "Schnappschuss importieren",
    "settings.importArchiveFailed": "Archiv-Import fehlgeschlagen.",
    "settings.lastImportResult": "Letztes Importergebnis",
    "settings.watchFolderScan": "Watch-Folder-Scan",
    "settings.watchFolderServer": "Server-Watch-Folder",
    "settings.watchFolderServerDescription": "Dies ist der konfigurierte Importordner des Archivservers, nicht ein Ordner auf diesem Desktop.",
    "settings.watchFolderStatusFailed": "Der Status des Server-Watch-Folders konnte nicht geladen werden.",
    "settings.emailInbox": "E-Mail-Postfach",
    "settings.emailInboxDescription": "Ein dediziertes Postfach, das der Server abruft; Anhänge werden Dokumente. Nicht zu verwechseln mit den überwachten Ordnern, die Verzeichnisse lesen.",
    "settings.emailInboxStatusFailed": "Der Postfach-Status konnte nicht geladen werden.",
    "settings.emailInboxPollFailed": "Der Abruf konnte nicht eingeplant werden.",
    "settings.pollNow": "Jetzt abrufen",
    "settings.lastPoll": "Letzter Abruf",
    "settings.neverPolled": "nie",
    "settings.emailImported": "Importiert",
    "settings.emailSkipped": "Übersprungen",
    "settings.emailRejected": "Abgelehnt",
    "settings.recentRejections": "Zuletzt abgelehnt",
    "settings.lastScan": "Letzter Scan",
    "settings.lastImport": "Letzter Import",
    "settings.neverScanned": "Nie",
    "settings.path": "Pfad",
    "settings.imported": "Importiert",
    "settings.duplicates": "Duplikate",
    "settings.unsupported": "Nicht unterstützt",
    "settings.failures": "Fehler",
    "settings.planned": "Geplant",
    "settings.total": "Gesamt",
    "settings.currentScanResults": "Aktuelle Scan-Ergebnisse",
    "settings.itemOne": "Eintrag",
    "settings.itemOther": "Eintrage",
    "settings.reason": "Grund",
    "settings.destination": "Ziel",
    "settings.openDocument": "Dokument öffnen",
    "settings.inspectExtractedFields": "Extrahierte Felder prüfen",
    "settings.currentScanIssues": "Aktuelle Scan-Probleme",
    "settings.code": "Code",
    "settings.recentScans": "Letzte Scans",
    "settings.liveScan": "Live-Scan",
    "settings.failedToScanWatchFolder": "Watch Folder konnte nicht gescannt werden.",
    "settings.failedToLoadScanResultDetails": "Details des Scan-Ergebnisses konnten nicht geladen werden",
    "settings.failedToExportArchive": "Archiv konnte nicht exportiert werden",
    "settings.failedToImportArchive": "Archiv konnte nicht importiert werden",
    "settings.failedToFetchStatus": "Status konnte nicht geladen werden",
    "settings.processingActivity": "Verarbeitungsaktivitat",
    "settings.processingActivityDescription": "Queue-Tiefen, Dokumentstatus-Aufschlüsselung und letzte Jobs",
    "settings.loadingProcessingStatus": "Verarbeitungsstatus wird geladen...",
    "settings.failedToLoadProcessingStatus": "Verarbeitungsstatus konnte nicht geladen werden.",
    "settings.ocrQueue": "OCR-Queue",
    "settings.embedQueue": "Embedding-Queue",
    "settings.totalDocs": "Dokumente gesamt",
    "settings.documentsByStatus": "Dokumente nach Status",
    "settings.recentJobs": "Letzte Jobs",
    "settings.noProcessingJobs": "Noch keine Verarbeitungsjobs.",
    "settings.loadingExtractedFields": "Extrahierte Felder werden geladen...",
    "settings.failedToLoadExtractedFields": "Extrahierte Felder konnten nicht geladen werden.",
    "settings.noExtractedFieldsYet": "Noch keine extrahierten Felder verfügbar.",
    "settings.keyFieldExtractionUnavailable": "Die Extraktion von Schlüsselfeldern ist für dieses Dokument noch nicht verfügbar.",
    "settings.foundValues": "Gefundene Werte",
    "settings.noKeyFieldsFound": "Noch keine Schlüsselfelder gefunden.",
    "settings.missingKeyFields": "Fehlende Schlüsselfelder",
    "settings.noneMissing": "Keine fehlend.",
    "settings.confidence": "Konfidenz",
    "settings.threshold": "Schwelle",
    "settings.secondsAgo": "s her",
    "settings.minutesAgo": "m her",
    "settings.hoursAgo": "h her",
    "settings.aiProviders": "KI & Anbieter",
    "settings.aiProvidersDescription": "Konfigurierte KI-Anbieter für Chat, Embeddings und Dokumentverarbeitung",
    "settings.loadingProviderConfiguration": "Anbieterkonfiguration wird geladen...",
    "settings.unableToLoadProviderConfiguration": "Anbieterkonfiguration konnte nicht geladen werden",
    "settings.chatModel": "Chat-Modell",
    "settings.active": "aktiv",
    "settings.noChatProviderConfigured": "Kein Chat-Anbieter konfiguriert. Setze `ACTIVE_CHAT_PROVIDER` mit passenden Zugangsdaten oder konfiguriere einen unterstützten Chat-Anbieter.",
    "settings.chatProviders": "Chat-Anbieter",
    "settings.configured": "konfiguriert",
    "settings.notConfigured": "nicht konfiguriert",
    "settings.embeddingProviders": "Embedding-Anbieter",
    "settings.available": "verfügbar",
    "settings.parseProviders": "Parse-Anbieter",
    "settings.fallback": "Fallback",
    "settings.processingMode": "Verarbeitungsmodus",
    "settings.pendingReview": "Prüfung ausstehend",
    "settings.failedToFetchHealth": "Health-Status konnte nicht geladen werden",
    "settings.failedToFetchProviders": "Anbieter konnten nicht geladen werden",
    "settings.failedToFetchReadiness": "Readiness konnte nicht geladen werden",
    "settings.systemHealth": "Systemzustand",
    "settings.systemHealthDescription": "Serverstatus und Readiness-Prüfungen",
    "settings.checkingHealth": "Health wird geprüft...",
    "settings.unableToReachServer": "Server konnte nicht erreicht werden",
    "settings.server": "Server",
    "settings.runningReadinessChecks": "Readiness-Prüfungen laufen...",
    "settings.readinessChecks": "Readiness-Prüfungen",
    "settings.ok": "ok",
    "settings.fail": "fehler",
    "import.title": "Dokumente importieren",
    "import.subtitle": "Dateien werden lokal per OCR erfasst und klassifiziert. PDF, JPEG, PNG, TIFF, HEIC.",
    "import.dropHere": "Dateien hier ablegen oder",
    "import.browse": "durchsuchen",
    "import.watchNote": "Der Überwachungsordner",
    "import.watchNoteTail": "importiert automatisch.",
    "import.queue": "Warteschlange",
    "import.processing": "Verarbeitung",
    "import.done": "Fertig",
    "import.duplicate": "Duplikat",
    "import.failed": "Fehlgeschlagen",
    "import.embeddingFailed": "Indexierung für die Suche fehlgeschlagen",
    "import.unsupportedFormat": "Nicht unterstützter Dateityp. Verwende PDF, JPEG, PNG, TIFF oder HEIC.",
    "import.oversized": "Die Datei überschreitet das Desktop-Importlimit von 64 MiB.",
    "import.review": "Prüfung",
    "import.retry": "Erneut versuchen",
    "import.clearFinished": "Fertige entfernen",
    "import.cancelAll": "Alle abbrechen",
    "import.stageUpload": "Upload",
    "import.stageOcr": "OCR",
    "import.stageExtract": "Extraktion",
    "import.stageEmbed": "Embedding",
    "import.filedAs": "Abgelegt als",
    "import.alreadyInArchive": "Bereits im Archiv",
    "import.pages": "Seiten",
    "import.page": "Seite",
    "import.lastScan": "letzter Scan",
    "import.pickedUpToday": "heute übernommen",
    "upload.remove": "Entfernen",
    "upload.titleOverrideOptional": "Titelüberschreibung (optional)",
    "upload.autoDetectedFromContent": "Automatisch aus dem Inhalt erkannt",
    "upload.clearAll": "Alle entfernen",
    "upload.uploading": "Wird hochgeladen...",
    "upload.file": "Datei",
    "upload.files": "Dateien",
    "upload.complete": "Upload abgeschlossen",
    "upload.documentWas": "Dokument wurde",
    "upload.documentsWere": "Dokumente wurden",
    "upload.uploadedSuccessfully": "erfolgreich hochgeladen",
    "upload.failed": "fehlgeschlagen",
    "upload.viewDocuments": "Dokumente ansehen",
    "upload.uploadMore": "Mehr hochladen",
    "today.title": "Heute",
    "today.due": "Fällig",
    "today.task": "Aufgabe",
    "today.openTasks": "Offene Aufgaben",
    "today.overdue": "Überfällig",
    "today.thisMonth": "Diesen Monat",
    "today.invoices": "Rechnungen",
    "today.addFilter": "+ Filter",
    "today.sortedBy": "Sortiert nach",
    "today.dueDate": "Fälligkeit",
    "today.openCount": "offen",
    "today.nothingDue": "Im Moment ist nichts zu tun",
    "today.selectPrompt": "Aufgabe auswählen, um das Dokument zu sehen",
    "today.extractedFields": "Erkannte Felder",
    "today.needsReview": "Prüfung nötig",
    "today.confirmAndFile": "Bestätigen und ablegen",
    "today.openDocument": "Dokument öffnen",
    "today.openHint": "öffnen",
    "today.confirmHint": "bestätigen",
    "today.nextHint": "weiter",
    "today.issueDate": "Ausstellungsdatum",
    "today.reference": "Referenz",
    "today.documentType": "Dokumententyp",
    "today.previewUnavailable": "Keine Vorschau verfügbar",
    "timeline.monthError": "Dieser Monat konnte nicht geladen werden.",
    "filters.title": "Filter",
    "filters.clear": "Zurücksetzen",
    "filters.clearAll": "Alle zurücksetzen",
    "filters.status": "Status",
    "filters.year": "Jahr",
    "filters.type": "Typ",
    "filters.correspondent": "Korrespondent",
    "filters.tag": "Schlagwort",
    "filters.category": "Kategorie",
    "filters.uncategorized": "Ohne Kategorie",
    "groups.byCorrespondents": "Absender",
    "groups.byCategories": "Kategorien",
    "groups.categoriesCaption": "Lebensbereiche, skaliert nach Dokumentanzahl. Ein Klick öffnet die Dokumente.",
    "filters.date": "Datum",
    "filters.dateFrom": "Von",
    "filters.dateTo": "Bis",
    "filters.amount": "Betrag",
    "filters.min": "Min",
    "filters.max": "Max",
    "filters.searchPlaceholder": "Filtern…",
    "filters.noMatches": "Keine Treffer",
    "filters.chipSearch": "Suche",
    "groups.empty": "Keine Korrespondenten passen zu den Filtern.",
    "groups.groupedBy": "Nach Korrespondent gruppiert",
    "groups.caption": "Die Blockgröße zeigt die Anzahl der Dokumente.",
    "timeline.empty": "Keine datierten Dokumente passen zu den Filtern.",
    "timeline.emptyMonth": "Keine Dokumente in diesem Monat.",
    "timeline.loadingMonth": "Monat wird geladen",
    "timeline.unpaid": "offen",
    "timeline.caption": "Die Balkenlänge zeigt die Anzahl der Dokumente; die gelbe Markierung kennzeichnet Monate mit offenen Fristen.",
    "documentDetail.needsReview": "Prüfung nötig",
    "documentDetail.original": "Original",
    "documentDetail.searchablePdf": "Durchsuchbares PDF",
    "documentDetail.confirm": "Bestätigen",
    "documentDetail.fields": "Felder",
    "documentDetail.removeTag": "Schlagwort entfernen",
    "documentDetail.addTag": "Schlagwort hinzufügen…",
    "documentDetail.searchCorrespondent": "Suchen oder anlegen…",
    "documentDetail.fieldLocked": "Feld gesperrt",
    "documentDetail.fieldsLocked": "Felder gesperrt",
    "documentDetail.moreFields": "Weitere Felder",
    "documentDetail.whyReview": "Warum Prüfung nötig ist",
    "documentDetail.processing": "Verarbeitung",
    "documentDetail.parseProvider": "Parse-Anbieter",
    "documentDetail.embedding": "Embedding",
    "documentDetail.pages": "Seiten",
    "documentDetail.chunks": "Chunks",
    "documentDetail.discard": "Verwerfen",
    "documentDetail.page": "Seite",
    "documentDetail.zoomIn": "Vergrößern",
    "documentDetail.zoomOut": "Verkleinern",
    "documentDetail.qa": "Q&A",
    "omnibar.placeholder": "Suchen, fragen oder springen…",
    "omnibar.sectionAsk": "Das Archiv fragen",
    "omnibar.sectionDocuments": "Dokumente",
    "omnibar.sectionActions": "Aktionen",
    "omnibar.sectionJump": "Springen zu",
    "omnibar.goToday": "Heute",
    "omnibar.goDocuments": "Dokumente",
    "omnibar.goTaxes": "Steuern",
    "omnibar.goReview": "Prüfungswarteschlange",
    "omnibar.goImport": "Dateien importieren",
    "omnibar.goSettings": "Einstellungen",
    "omnibar.kindCorrespondent": "Korrespondent",
    "omnibar.kindType": "Typ",
    "omnibar.kindTag": "Schlagwort",
    "omnibar.footerNavigate": "navigieren",
    "omnibar.footerOpen": "öffnen",
    "omnibar.footerAsk": "fragen",
    "omnibar.footerCommands": "Befehle",
    "settingsNav.general": "Allgemein",
    "settingsNav.taxonomy": "Tags & Taxonomie",
    "settingsNav.providers": "KI-Anbieter",
    "documents.reprocess": "Neu verarbeiten",
    "documents.date": "Datum",
    "documents.selectAll": "Alle auswählen",
    "documents.flagReview": "Prüfung",
    "documents.flagFailed": "fehlgeschlagen",
    "documents.flagUnfiled": "nicht abgelegt",
    "documents.selected": "ausgewählt",
    "documents.bulkTag": "Schlagwort",
    "documents.bulkSetType": "Typ setzen",
    "documents.bulkTagTitle": "{count} Dokumente taggen",
    "documents.bulkTagDescription": "Ein Schlagwort auf allen ausgewählten Dokumenten hinzufügen oder entfernen. Andere Schlagworte bleiben unberührt.",
    "documents.bulkTagAdd": "Schlagwort hinzufügen",
    "documents.bulkTagRemove": "Schlagwort entfernen",
    "documents.bulkPickTag": "Schlagwort wählen…",
    "documents.bulkTypeTitle": "Typ von {count} Dokumenten setzen",
    "documents.bulkTypeDescription": "Jedes ausgewählte Dokument erhält diesen Dokumenttyp.",
    "documents.bulkTypeNone": "Kein Typ (unsortiert)",
    "documents.bulkApply": "Anwenden",
    "documents.bulkCancel": "Abbrechen",
    "documents.bulkPartialFailure": "{count} Dokumente konnten nicht aktualisiert werden und bleiben ausgewählt — ein erneuter Versuch trifft nur diese.",
    "documents.bulkExport": "Exportieren",
    "documents.bulkDelete": "Löschen",
    "documents.clearSelection": "Aufheben",
    "dashboard.noTasksInView": "Keine Aufgaben in Ansicht",
    "dashboard.correspondent": "Korrespondenz",
    "dashboard.document": "Dokument",
    "dashboard.whatToDo": "Aufgabe",
    "dashboard.amount": "Betrag",
    "dashboard.deadline": "Frist",
    "dashboard.action": "Aktion",
    "dashboard.unfiled": "Nicht zugeordnet",
    "dashboard.documentFallback": "Dokument",
    "dashboard.overdueDays": "T überfällig",
    "dashboard.daysLeft": "T verbleibend",
    "dashboard.saving": "Wird gespeichert...",
    "dashboard.done": "Erledigt",
    "dashboard.failedToCompleteTask": "Aufgabe konnte nicht abgeschlossen werden",
    "dashboard.loadingAtlas": "Wird geladen…",
    "dashboard.failedToLoadInsights": "Dashboard-Einblicke konnten nicht geladen werden. Bitte versuche es erneut.",
    "dashboard.retry": "Erneut versuchen",
    "dashboard.pendingReview": "Prüfung ausstehend",
    "documentDetail.loadDoc": "Dokument konnte nicht geladen werden",
    "documentDetail.loadText": "Dokumenttext konnte nicht geladen werden",
    "documentDetail.loadHistory": "Dokumentverlauf konnte nicht geladen werden",
    "documentDetail.backToDocuments": "Zurück zu Dokumenten",
    "documentDetail.notFound": "Dokument nicht gefunden",
    "documentDetail.returnToDocuments": "Zu Dokumenten zurückkehren",
    "documentDetail.documents": "Dokumente",
    "documentDetail.pendingReview": "Prüfung ausstehend",
    "documentDetail.reviewResolved": "Prüfung abgeschlossen",
    "documentDetail.preview": "Vorschau",
    "documentDetail.ocrText": "OCR-Text",
    "documentDetail.intelligence": "Intelligenz",
    "documentDetail.details": "Details",
    "documentDetail.history": "Verlauf",
    "documentDetail.previewUnavailable": "Vorschau nicht verfügbar",
    "documentDetail.downloadFile": "Datei herunterladen",
    "documentDetail.loadPreviewFailed": "Dokumentvorschau konnte nicht geladen werden.",
    "documentDetail.loadDocumentTextFailed": "Dokumenttext konnte nicht geladen werden.",
    "documentDetail.noOcr": "Kein OCR-Text für dieses Dokument verfügbar.",
    "documentDetail.documentPreviewTitle": "Dokumentvorschau",
    "documentDetail.loadingContent": "Inhalt wird geladen...",
    "documentDetail.browserNoVideo": "Dein Browser unterstützt keine Videowiedergabe.",
    "documentDetail.browserNoAudio": "Dein Browser unterstützt keine Audiowiedergabe.",
    "documentDetail.unsupportedPreviewPrefix": "Dieser Dateityp",
    "documentDetail.unsupportedPreviewSuffix": "kann im Browser nicht angezeigt werden. Lade die Datei herunter, um sie anzusehen.",
    "documentDetail.failedToLoadTags": "Tags konnten nicht geladen werden",
    "documentDetail.failedToLoadCorrespondents": "Korrespondenzen konnten nicht geladen werden",
    "documentDetail.failedToLoadDocumentTypes": "Dokumenttypen konnten nicht geladen werden",
    "documentDetail.failedToLoadDocumentPreview": "Dokumentvorschau konnte nicht geladen werden",
    "documentDetail.failedToFetchProviders": "Anbieter konnten nicht geladen werden",
    "documentDetail.failedToUpdateDocument": "Dokument konnte nicht aktualisiert werden",
    "documentDetail.generatedSummary": "Generierte Zusammenfassung",
    "documentDetail.summaryGenerating": "Wird erstellt…",
    "documentDetail.summaryRegenerate": "Neu erstellen",
    "documentDetail.summaryFailed": "Die Zusammenfassung konnte nicht erstellt werden.",
    "documentDetail.summaryStreamEnded": "Das Archiv hat den Zusammenfassungs-Stream unerwartet beendet.",
    "documentDetail.titleCandidate": "Titelvorschlag",
    "documentDetail.provider": "Anbieter",
    "documentDetail.typeSpecificFields": "Typspezifische Felder",
    "documentDetail.noExtractedFields": "Keine extrahierten Felder verfügbar.",
    "documentDetail.source": "Quelle:",
    "documentDetail.arrivedByEmail": "Per E-Mail eingegangen",
    "documentDetail.location": "Position:",
    "documentDetail.pageWord": "Seite",
    "documentDetail.lineWord": "Zeile",
    "documentDetail.taggingCorrespondent": "Tags & Korrespondenz",
    "documentDetail.correspondent": "Korrespondenz",
    "documentDetail.strategy": "Strategie",
    "documentDetail.validation": "Validierung",
    "documentDetail.warnings": "Warnungen",
    "documentDetail.errors": "Fehler",
    "documentDetail.runId": "Lauf-ID",
    "documentDetail.providerOrder": "Anbieter-Reihenfolge",
    "documentDetail.documentHistory": "Dokumentverlauf",
    "documentDetail.noAuditEvents": "Für dieses Dokument wurden noch keine Audit-Ereignisse aufgezeichnet.",
    "documentDetail.metadata": "Metadaten",
    "documentDetail.edit": "Bearbeiten",
    "documentDetail.save": "Speichern",
    "documentDetail.failedToSaveChanges": "Änderungen konnten nicht gespeichert werden.",
    "documentDetail.savingWillLock": "Speichern sperrt",
    "documentDetail.lockedFieldsSticky": "Bereits gesperrte Felder bleiben überschrieben, bis du sie leerst.",
    "documentDetail.changedFieldsSticky": "Nur geänderte Felder werden zu dauerhaften manuellen Überschreibungen.",
    "documentDetail.title": "Titel",
    "documentDetail.selectCorrespondent": "Korrespondenz auswählen",
    "documentDetail.noCorrespondent": "Keine Korrespondenz",
    "documentDetail.addNewCorrespondent": "Neue Korrespondenz hinzufügen",
    "documentDetail.add": "Hinzufügen",
    "documentDetail.createCorrespondentHelp": "Erstelle hier eine neue Korrespondenz, falls sie nicht in der Liste steht.",
    "documentDetail.failedToCreateCorrespondent": "Korrespondenz konnte nicht erstellt werden.",
    "documentDetail.savingWillLockField": "Speichern sperrt dieses Feld.",
    "documentDetail.unknown": "Unbekannt",
    "documentDetail.documentType": "Dokumenttyp",
    "documentDetail.selectDocumentType": "Dokumenttyp auswählen",
    "documentDetail.noDocumentType": "Kein Dokumenttyp",
    "documentDetail.unclassified": "Nicht klassifiziert",
    "documentDetail.issueDate": "Ausstellungsdatum",
    "documentDetail.currency": "Währung",
    "documentDetail.unlock": "Entsperren",
    "documentDetail.documentIntelligence": "Dokumentintelligenz",
    "documentDetail.noAgentIntelligence": "Für dieses Dokument ist noch keine Agentenintelligenz verfügbar.",
    "documentDetail.routing": "Routing",
    "documentDetail.type": "Typ:",
    "documentDetail.subtype": "Untertyp:",
    "documentDetail.model": "Modell:",
    "documentDetail.pipeline": "Pipeline",
    "documentDetail.framework": "Framework",
    "documentDetail.status": "Status",
    "documentDetail.system": "System",
    "documentDetail.noTags": "Keine Tags",
    "documentDetail.taxonomyOptionsLoadFailed": "Taxonomieoptionen für manuelle Überschreibungen konnten nicht geladen werden.",
    "documentDetail.manualOverrides": "Manuelle Überschreibungen",
    "documentDetail.none": "Keine",
    "documentDetail.removed": "Entfernt",
    "documentDetail.lockedField": "Feld gesperrt",
    "documentDetail.lockedFields": "Felder gesperrt",
    "documentDetail.stickyOverrideHint": "Bearbeitungen an unterstützten Feldern erzeugen manuelle Überschreibungen, die eine Neuverarbeitung überstehen.",
    "documentDetail.clear": "Leeren",
    "documentDetail.failedToClearOverride": "Manuelle Überschreibung konnte nicht entfernt werden.",
    "documentDetail.confidence": "Konfidenz",
    "documentDetail.processingStatus": "Verarbeitungsstatus",
    "documentDetail.embeddingStatus": "Embedding-Status",
    "documentDetail.ocrProvider": "OCR-Anbieter",
    "documentDetail.embeddingModel": "Embedding-Modell",
    "documentDetail.created": "Erstellt",
    "documentDetail.processed": "Verarbeitet",
    "documentDetail.documentClass": "Dokumentenklasse",
    "documentDetail.requiredFields": "Pflichtfelder:",
    "documentDetail.missingFields": "Fehlende Felder:",
    "documentDetail.threshold": "Schwelle",
    "documentDetail.resolveReview": "Prüfung abschließen",
    "documentDetail.requeue": "Neu einreihen",
    "documentDetail.failedToResolveReview": "Prüfung konnte nicht abgeschlossen werden.",
    "documentDetail.failedToRequeue": "Dokument konnte nicht neu eingereiht werden.",
    "documentDetail.actions": "Aktionen",
    "documentDetail.reprocessDocument": "Dokument neu verarbeiten",
    "documentDetail.failedToReprocessDocument": "Dokument konnte nicht neu verarbeitet werden.",
    "documentDetail.downloadOriginal": "Original herunterladen",
    "documentDetail.downloadSearchable": "Durchsuchbares PDF herunterladen",
    "documentDetail.downloadFailed": "Das Dokument konnte nicht heruntergeladen werden.",
    "documentDetail.deleteDocument": "Dokument löschen",
    "documentDetail.cannotDeleteWhileProcessing": "Dokumente können nicht gelöscht werden, während die Verarbeitung läuft.",
    "documentDetail.failedToDeleteDocument": "Dokument konnte nicht gelöscht werden.",
    "documentDetail.lastProcessingError": "Letzter Verarbeitungsfehler",
    "documentDetail.reprocessDialogTitle": "Dokument neu verarbeiten",
    "documentDetail.reprocessDialogDescription": "Wähle den OCR-Anbieter für die Neuverarbeitung aus.",
    "documentDetail.selectProvider": "Anbieter auswählen",
    "documentDetail.active": "aktiv",
    "documentDetail.fallback": "Fallback",
    "documentDetail.lastProcessedWith": "Zuletzt verarbeitet mit:",
    "documentDetail.cancel": "Abbrechen",
    "documentDetail.reprocessing": "Neuverarbeitung läuft...",
    "documentDetail.reprocess": "Neu verarbeiten",
    "documentDetail.deleteDialogTitle": "Dokument löschen",
    "documentDetail.deleteDialogDescription": "Dies löscht das Dokument, seine OCR-Ausgabe, Embeddings und generierten Dateien dauerhaft. Diese Aktion kann nicht rückgängig gemacht werden.",
    "documentDetail.deleting": "Wird gelöscht...",
    "documentDetail.deletePermanently": "Dauerhaft löschen",
    "documentDetail.dueDate": "Fälligkeitsdatum",
    "documentDetail.expiryDate": "Ablaufdatum",
    "documentDetail.amount": "Betrag",
    "documentDetail.referenceNumber": "Referenznummer",
    "documentDetail.holderName": "Name des Inhabers",
    "documentDetail.issuingAuthority": "Ausstellende Behörde",
    "documentDetail.tags": "Tags",
    "documentDetail.filterTags": "Tags filtern...",
    "documentDetail.selectedTags": "Ausgewählte Tags",
    "documentDetail.searchAddTag": "Suche nach bestehenden Tags oder erstelle einen neuen.",
    "documentDetail.matchingTags": "Passende Tags",
    "documentDetail.createTag": "Tag erstellen",
    "documentDetail.savingWillLockAmountFields": "Speichern sperrt die geänderten Betragsfelder.",
    "documentDetail.savingWillLockTagSelection": "Speichern sperrt die Tag-Auswahl.",
    "documentDetail.failedToCreateTag": "Tag konnte nicht erstellt werden.",
    "documentDetail.allMatchingTagsSelected": "Alle passenden Tags sind bereits ausgewählt.",
    "documentDetail.noTagsMatchFilter": "Keine Tags entsprechen dem aktuellen Filter.",
    "documentDetail.noTagsAvailable": "Keine Tags verfügbar.",
    "documentDetail.askAboutDocument": "Fragen zu diesem Dokument",
    "documentDetail.clearHistory": "Verlauf leeren",
    "documentDetail.referencedExcerpts": "Referenzierte Auszüge",
    "documentDetail.searchingChunks": "Dokumentabschnitte werden durchsucht...",
    "documentDetail.failedToAnswer": "Antwort konnte nicht erzeugt werden",
    "documentDetail.askQuestionPlaceholder": "Eine Frage zu diesem Dokument stellen...",
    "documentDetail.ask": "Fragen",
  },
};

type I18nContextValue = {
  language: AppLanguage;
  t: (key: TranslationKey) => string;
};

const I18nContext = createContext<I18nContextValue | null>(null);

function detectBrowserLanguage(): AppLanguage {
  if (typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("de")) {
    return "de";
  }

  return "en";
}

export function I18nProvider({
  language,
  children,
}: {
  language?: AppLanguage | null;
  children: ReactNode;
}) {
  const activeLanguage = language ?? detectBrowserLanguage();
  const value = useMemo<I18nContextValue>(() => ({
    language: activeLanguage,
    t: (key) => messages[activeLanguage][key],
  }), [activeLanguage]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within I18nProvider");
  }

  return context;
}
