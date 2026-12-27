/**
 * Documentation contracts for the JSON format (schemaVersion 14).
 * These JSDoc types do not add runtime validation or a build step.
 * Runtime validation lives in server/domain/validation.js.
 * Optional metadata is intentionally omitted from minimal examples.
 *
 * @typedef {Object} Photo
 * @property {string} id
 * @property {import('./photo-images.js').PhotoAdjustment} [adjustment] Original-image editing state.
 * @property {import('./photo-images.js').PhotoCutout} [cutout] Selected or retained transparent derivative.
 * @property {string} path Relative path, e.g.
 * images/<bottle-id>/photo-<id>.jpg.
 * @property {string} [createdAt] ISO timestamp.
 * @property {'external'|'whiskybase'} [source] External reference image (including legacy Whiskybase imports); not proof of ownership.
 *
 * @typedef {Object} BottleFile
 * @property {string} id UUID identifying this attachment.
 * @property {string} name Original filename shown to the user.
 * @property {string} path Relative path: documents/<bottle-id>/<file-id>.<ext>.
 * @property {number} size Number of bytes on disk.
 * @property {string} mimeType MIME type derived from the allowed extension.
 * @property {string} sha256 SHA-256 checksum of the stored bytes.
 * @property {string} uploadedAt ISO timestamp.
 * @property {boolean} [purchaseEvidence] User-designated purchase evidence, not independently verified.
 *
 * @typedef {Object} Bottle
 * @property {string} [deleteRevision] Read-only strong validator including attachments.
 * @property {string} [editRevision] Read-only strong validator for metadata edits.
 * @property {string[]} [tags] User labels assigned to this physical bottle.
 * @property {string} id Stable UUID, independent of the inventory number.
 * @property {string|null} [bottleNumber] Individual manufacturer-assigned bottle number, up to 180 characters.
 * @property {string} inventoryNumber Printed/scanned identifier; preserve
 * leading zeros.
 * @property {'standard'|'sample'} volumeType Type of this exact physical
 * bottle.
 * @property {number|null} [volumeMl] Actual volume of this bottle (samples
 * can have a different size).
 * @property {'closed'|'open'|'empty'} status
 * @property {Photo[]} [photos]
 * @property {BottleFile[]} [files] Invoice PDFs, supporting pictures, and
 * other records.
 * @property {string} [comment]
 * @property {string} [purchaseDate]
 * @property {string} [openedAt] YYYY-MM-DD opening date.
 * @property {string|null} [emptiedAt] YYYY-MM-DD date bottle became empty;
 * optional for legacy bottles.
 * @property {string|null} [merchant] Seller or merchant of the physical bottle.
 * @property {number|null} [purchasePrice]
 * @property {string} [currency]
 * @property {string} [createdAt]
 * @property {string} [updatedAt]
 *
 * @typedef {Object} Tasting
 * @property {string} [editRevision] Read-only strong validator for metadata edits.
 * @property {string} id Independent, immutable tasting UUID.
 * @property {string} tastedOn YYYY-MM-DD local tasting date.
 * @property {string} [title] Optional tasting title.
 * @property {{nose:string,palate:string,finish:string}} tastingNotes
 * @property {number|null} rating Optional score from 0 to 100.
 * @property {string} [ratingComment] Optional overall comment on the rating,
 * up to 10,000 characters.
 * @property {import('./flavor-profile.js').FlavorProfile|null} flavorProfile Ten normalized sensory axes (older raw records may have eight).
 * @property {string|null} whiskyColor A fixed whisky colour key or
 * custom:#rrggbb (restricted warm whisky hue).
 * @property {string} createdAt ISO timestamp.
 * @property {string} updatedAt ISO timestamp.
 *
 * @typedef {Object} Bottling
 * @property {string} [deleteRevision] Read-only strong validator including child records.
 * @property {string} [editRevision] Read-only strong validator for metadata edits.
 * @property {string[]} [tags] User labels assigned to this release.
 * @property {string} id
 * @property {string} name
 * @property {string|null} [subtitle] Optional release subtitle, up to 180 characters.
 * @property {string|null} [label] Optional descriptive label, up to 180 characters.
 * @property {string|null} [bottledFor] Commissioning customer, up to 180 characters.
 * @property {string|null} [market] Intended market, up to 180 characters.
 * @property {string} [fullName] Derived read-only API metadata; not persisted.
 * @property {string|null} [distilleryId] Legacy single-distillery reference.
 * @property {string|null} [whiskybaseId] Optional numeric external catalogue identifier.
 * @property {string|null} [whiskybaseUrl] External Whiskybase reference URL.
 * @property {string[]} distilleryIds Zero, one, or multiple known contributors.
 * @property {string|null} [whiskyType]
 * @property {string|null} [brand]
 * @property {string} [bottler]
 * @property {boolean} [compositionComplete]
 * @property {boolean|null} [coloured] Unknown when null or absent.
 * @property {boolean|null} [chillFiltered] Unknown when null or absent.
 * @property {boolean|null} [caskStrength] Unknown when null or absent.
 * @property {boolean|null} [singleCask] Unknown when null or absent.
 * @property {boolean|null} [coreRange] Unknown when null or absent.
 * @property {number|null} [ageYears]
 * @property {number|null} [abv]
 * @property {number|null} [volumeMl] Optional nominal size stated for the
 * release; NOT the physical bottle type.
 * @property {string|null} [distillationDate] YYYY-MM-DD when the full date
 * is known.
 * @property {string|null} [bottlingDate] YYYY-MM-DD when the full date is
 * known.
 * @property {number[]} [distillationYears] All known years, including years of exact dates.
 * @property {string[]} [distillationDates] Known exact ISO calendar dates.
 * @property {number|null} [distillationYear] Legacy singleton projection.
 * @property {number|null} [bottlingYear]
 * @property {number|null} [releaseYear] Calendar year the release was issued.
 * @property {'complete'|'incomplete'} [completionStatus]
 * @property {Tasting[]} tastings Independent tastings; the only persisted
 * owned-tasting source.
 * No legacy tasting fields or redundant rating summaries are persisted.
 * @property {Bottle[]} bottles Physical bottles are nested; no top-level
 * bottles array.
 * @property {string} [createdAt]
 * @property {string} [updatedAt]
 *
 * @typedef {Object} Distillery
 * @property {string} [editRevision] Read-only strong validator for metadata edits.
 * @property {string} id
 * @property {string} name
 * @property {string} [status]
 * @property {string} [country] Geography of the producing site, not the
 * bottler.
 * @property {string} [region] Whisky region from the catalogue or a user entry. An explicit
 * empty string keeps a cleared region blank during catalogue enrichment.
 * @property {number|null} [latitude] Optional surveyed coordinate; takes
 * precedence over curated locations.
 * @property {number|null} [longitude]
 *
 * @typedef {Object} ExternalTastingBottling
 * @property {string} name Release name of an unowned whisky.
 * @property {string} [subtitle] Optional release subtitle, up to 180 characters.
 * @property {string} [fullName] Derived read-only API metadata; not persisted.
 * @property {string} distillery Optional free-text distillery.
 * @property {string} bottler Optional free-text bottler.
 * @property {number|null} ageYears
 * @property {number|null} abv
 * @property {number|null} releaseYear
 *
 * @typedef {Tasting & {bottling: ExternalTastingBottling}} StandaloneTasting
 *
 * @typedef {Object} FlightPlanItem
 * @property {string} bottlingId Owned release identifier.
 * @property {string} bottleId Physical bottle intended for the session.
 * @property {'noProfile'|'untried'|'contrast'|'similar'|'intensity'|'manual'} [reason] Rationale for the planned selection.
 *
 * @typedef {Object} TastingFlight
 * @property {string} [editRevision] Read-only strong validator for metadata edits.
 * @property {string} id Stable UUID for the tasting session.
 * @property {string} name Name of the flight.
 * @property {string} date YYYY-MM-DD tasting session date.
 * @property {string} notes Optional comparison notes.
 * @property {string[]} tastingIds Ordered references to individual owned or
 * external tastings; each tasting is in at most one flight.
 * @property {'planned'|'inProgress'|'completed'} [phase] Lifecycle state; older flights omit it.
 * @property {FlightPlanItem[]} [planItems] Up to six distinct planned releases; missing bottles are retained.
 * @property {string} createdAt
 * @property {string} updatedAt
 *
 * @typedef {Object} CaskContractFields
 * @property {string} name
 * @property {string} provider
 * @property {string} reference
 * @property {string} acquiredOn
 * @property {number|null} price
 * @property {string} currency
 * @property {string} notes
 *
 * @typedef {Object} CaskPositionFields
 * @property {string} name
 * @property {'bottles'|'fraction'|'full'} kind
 * @property {number|null} percent
 * @property {number|null} expected
 * @property {'maturing'|'bottled'|'completed'|'cancelled'} phase
 * @property {string} distilleryId
 * @property {string} caskNumber
 * @property {string} caskType
 * @property {string} distilledOn
 * @property {string} expectedOn
 * @property {string} bottledOn
 * @property {number|null} price
 * @property {number|null} volume
 * @property {number|null} fill
 * @property {number|null} fillAbv
 * @property {string} storage
 * @property {string} notes
 *
 * @typedef {{id:string,bottlingId:string,bottleIds:string[],date:string}} CaskDelivery
 * @typedef {CaskPositionFields & {id:string,deliveries:CaskDelivery[]}} CaskPosition
 * @typedef {BottleFile & {role?: 'primaryImage'}} CaskDocument
 * @typedef {CaskContractFields & {id:string,positions:CaskPosition[],files:CaskDocument[]}} CaskParticipation
 *
 * @typedef {Object} Collection
 * @property {14} schemaVersion
 * @property {number} nextInventoryNumber
 * @property {string[]} reservedInventoryNumbers Historical numbers skipped
 * by automatic suggestions; may be manually reassigned once free.
 * @property {{editRevision?: string, establishedYear: number|null, savedViews?: import('./collection-saved-views.js').SavedView[], photoAutomation?: {cutout: boolean, adjustments: boolean}, photoMaxSide?: number|null, photoDisplayMaxSide?: number, customCategories?: Array<{id: string, name: string}>}} [settings] Optional
 * collection-wide preferences; older archives omit this.
 * @property {Distillery[]} distilleries
 * @property {Bottling[]} bottlings
 * @property {CaskParticipation[]} [caskParticipations] Optional additive cask contracts, independent of physical inventory.
 * @property {StandaloneTasting[]} externalTastings Standalone
 * tastings of unowned whisky, excluded from inventory and analytics.
 * @property {TastingFlight[]} tastingFlights Ordered session
 * groups; no duplication of individual notes.
 */
/**
 * Public collection response with a compact cask count instead of the full private contracts.
 * The count is derived at response time and must never be persisted as collection data.
 * @typedef {Omit<Collection, 'caskParticipations'> & {caskParticipationCount: number}} CollectionResponse
 */
/**
 * Compact authenticated quick-capture header projection, independent of the bottle editor.
 * @typedef {{role: 'producer'|'receiver', paired: boolean, device: {name: string, type: string, online: boolean}|null, pending: number}} CaptureHeaderStatus
 */
/**
 * A physical bottle in the FIFO capture queue.
 * @typedef {{bottleId: string, bottlingId: string, name: string, inventoryNumber: string}} CaptureItem
 * @typedef {{name: string, type: string, browser: string}} CaptureDevice
 * @typedef {{name: string, subtitle: string, bottle: Bottle, settings: {photoAutomation?: {cutout?: boolean, adjustments?: boolean}, photoMaxSide?: number|null, photoDisplayMaxSide?: number}, storage: string|null}} CaptureActive
 * @typedef {{id: string, owner: string|null, current: boolean, paired: boolean, device: (CaptureDevice & {lastSeen: number|null, ageSeconds: number|null, online: boolean})|null, producerOnline: boolean, expires: number, pending: number, completed: number}} CaptureManagementSession
 * @typedef {{role: 'producer'|'receiver', paired: boolean, device: (CaptureDevice & {lastSeen: number|null, ageSeconds: number|null, online: boolean})|null, completed: number, completedItems?: CaptureItem[], items: CaptureItem[], active: CaptureActive|null}} CaptureSnapshot
 */
export {};
