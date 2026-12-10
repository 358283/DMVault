import { APPLICATION_STATUS, type ApplicationStatus } from './types';
import { FILE_CATEGORIES, type FileCategory } from '$lib/features/files/types';

export type KnownInventionType =
	'Patent' | 'Utility Model' | 'Industrial Design' | 'Trademark' | 'Copyright';

export interface DocumentRequirement {
	id: string;
	label: string;
	description: string;
	category: FileCategory;
	required: boolean;
}

export interface StatusRequirementSummary {
	required: DocumentRequirement[];
	optional: DocumentRequirement[];
	relatedOfficeActions: string[];
	note: string | null;
}

export interface ExistingApplicationFile {
	file_id: string;
	application_id: string;
	file_name: string;
	category: FileCategory;
}

export interface RequirementCheckResult {
	enforced: boolean;
	satisfied: boolean;
	missing: DocumentRequirement[];
	fulfilledByExisting: Record<string, ExistingApplicationFile[]>;
}

const KNOWN_INVENTION_TYPES: readonly KnownInventionType[] = [
	'Patent',
	'Utility Model',
	'Industrial Design',
	'Trademark',
	'Copyright'
];

export function normalizeInventionType(inventionTypeName?: string | null): KnownInventionType {
	const normalized = (inventionTypeName ?? '').trim().toLowerCase();
	const matched = KNOWN_INVENTION_TYPES.find((type) => type.toLowerCase() === normalized);
	return matched ?? 'Patent';
}

export function isForwardStatusTransition(
	currentStatus: ApplicationStatus,
	targetStatus: ApplicationStatus
): boolean {
	return APPLICATION_STATUS.indexOf(targetStatus) > APPLICATION_STATUS.indexOf(currentStatus);
}

function req(
	id: string,
	label: string,
	description: string,
	category: FileCategory,
	required: boolean
): DocumentRequirement {
	return { id, label, description, category, required };
}

const OFFICE_ACTION_HINTS: Record<string, string> = {
	'Acknowledgement and Accordance of Filing Date':
		'IPOPHL has confirmed receipt and accorded a filing date; attach the official receipt or filing acknowledgement.',
	'Registrability Report':
		'Attach the IPOPHL Registrability Report and any prior-art or distinctiveness remarks.',
	'Formality Examination Report':
		'Attach the Formality Examination Report detailing administrative or formatting deficiencies.',
	'Subsequent Formality Examination Report':
		'Attach the follow-up Formality Examination Report and any updated compliance filing.',
	'Notice of Publication':
		'Attach the official Notice of Publication or e-Gazette publication extract.',
	'Substantive Examination Report':
		'Attach the Substantive Examination Report covering novelty, inventive step, or industrial applicability.',
	'Subsequent Substantive Examination Report':
		'Attach the subsequent Substantive Examination Report and any claim amendment or technical argument.',
	'Notice of Withdrawal':
		'Attach the Notice of Withdrawal issued by IPOPHL and supporting correspondence.',
	'Notice of Revival':
		'Attach the Notice of Revival or petition documentation restoring the application.',
	'Notice of Allowance':
		'Attach the Notice of Allowance and prepare the final issuance/publication fee receipt.',
	'Issuance of Registration Certificate':
		'Attach the issued Certificate of Registration and official fee confirmation.',
	'Issuance of LP Certificate':
		'Attach the issued Letters Patent Certificate and final fee receipt.',
	'Supplementary Office Action':
		'Attach the Supplementary Office Action and any supplemental response documents.',
	'Notice of UM Conversion':
		'Attach the Notice of Utility Model Conversion and updated specification or claims.',
	'Notice to Pay Annual Fee':
		'Attach the Notice to Pay Annual Fee and annuity payment receipt if available.',
	'Notice of Incomplete Application':
		'Attach the Notice of Incomplete Application along with the missing filing formality documents.',
	'Notice of Denial Request':
		'Attach the Notice of Denial Request and client or legal response notes.',
	'Completion of Final Requirements':
		'Attach the Completion of Final Requirements notice and proof of final fee settlement.'
};

export function getOfficeActionHint(officeActionName: string | null | undefined): string | null {
	if (!officeActionName) return null;
	return OFFICE_ACTION_HINTS[officeActionName.trim()] ?? null;
}

const EXAM_OFFICE_ACTIONS = [
	'Formality Examination Report',
	'Subsequent Formality Examination Report',
	'Substantive Examination Report',
	'Subsequent Substantive Examination Report',
	'Registrability Report',
	'Supplementary Office Action',
	'Notice of Revival',
	'Notice of UM Conversion',
	'Notice of Withdrawal',
	'Notice of Denial Request'
];

export function getStatusDocumentRequirements(
	targetStatus: ApplicationStatus,
	inventionTypeName?: string | null
): StatusRequirementSummary {
	const type = normalizeInventionType(inventionTypeName);

	switch (targetStatus) {
		case 'Client Intake':
			return {
				required: [],
				optional: [
					req(
						'intake-disclosure',
						'Invention Disclosure Form / Client Brief',
						'Initial technical disclosure, client intake questionnaire, or NDA.',
						'Client Correspondence',
						false
					)
				],
				relatedOfficeActions: [],
				note: 'Initial intake stage; no formal IPOPHL attachments are required.'
			};

		case 'Drafting':
			if (type === 'Industrial Design') {
				return {
					required: [
						req(
							'draft-id-drawings',
							'Design Drawings / Multi-View Photos',
							'Perspective, front, back, top, bottom, and side views of the industrial design.',
							'Drawings',
							true
						)
					],
					optional: [
						req(
							'draft-id-spec',
							'Description / Indication of Article',
							'Draft written description identifying the article embodying the design.',
							'Specification',
							false
						),
						req(
							'draft-id-brief',
							'Client Design Brief',
							'Reference photos, creator notes, or client instructions.',
							'Client Correspondence',
							false
						)
					],
					relatedOfficeActions: [],
					note: null
				};
			}
			if (type === 'Trademark') {
				return {
					required: [
						req(
							'draft-tm-mark',
							'Mark Representation / Logo',
							'Clear representation of the wordmark, logo, or slogan.',
							'Drawings',
							true
						)
					],
					optional: [
						req(
							'draft-tm-goods',
							'List of Goods & Services (Nice Classes)',
							'Draft Nice Classification schedule for the mark.',
							'Specification',
							false
						),
						req(
							'draft-tm-search',
							'Clearance Search / Client Approval',
							'Preliminary registrability search notes or client sign-off.',
							'Client Correspondence',
							false
						)
					],
					relatedOfficeActions: [],
					note: null
				};
			}
			if (type === 'Copyright') {
				return {
					required: [
						req(
							'draft-cr-work',
							'Work Deposit Copy (Manuscript / Source Code)',
							'Working copy of the literary, artistic, or software work for filing preparation.',
							'Specification',
							true
						)
					],
					optional: [
						req(
							'draft-cr-affidavit',
							'Draft Affidavit of Ownership',
							'Draft declaration of authorship or ownership.',
							'Declaration',
							false
						),
						req(
							'draft-cr-brief',
							'Client Brief',
							'Background notes and publication details from the client.',
							'Client Correspondence',
							false
						)
					],
					relatedOfficeActions: [],
					note: null
				};
			}
			return {
				required: [
					req(
						'draft-spec',
						'Draft Specification / Description',
						'Technical description of the background, summary, and preferred embodiments.',
						'Specification',
						true
					)
				],
				optional: [
					req(
						'draft-claims',
						'Draft Claims',
						'Initial independent and dependent claims defining the scope of protection.',
						'Claims',
						false
					),
					req(
						'draft-abstract',
						'Technical Abstract',
						'Concise summary of the technical disclosure.',
						'Abstract',
						false
					),
					req(
						'draft-drawings',
						'Technical Drawings / Schematics',
						'Reference diagrams or flowcharts illustrating the invention.',
						'Drawings',
						false
					),
					req(
						'draft-notes',
						'Client Disclosure / Prior Art Notes',
						'Invention disclosure notes or preliminary prior-art search results.',
						'Client Correspondence',
						false
					)
				],
				relatedOfficeActions: [],
				note: null
			};

		case 'Filing':
			if (type === 'Industrial Design') {
				return {
					required: [
						req(
							'filing-id-drawings',
							'Formal Multi-View Design Drawings',
							'IPOPHL-compliant formal views against a neutral background.',
							'Drawings',
							true
						),
						req(
							'filing-id-form',
							'ID Application Form & Filing Receipt',
							'Accomplished eIDfile application form and official filing fee receipt.',
							'Formality',
							true
						)
					],
					optional: [
						req(
							'filing-id-poa',
							'Signed Power of Attorney',
							'Appointment of resident agent or patent counsel.',
							'Power of Attorney',
							false
						),
						req(
							'filing-id-assignment',
							'Deed of Assignment',
							'Proof of right to apply when the applicant is not the creator.',
							'Assignment',
							false
						),
						req(
							'filing-id-priority',
							'Priority Document',
							'Certified foreign application copy for Paris Convention priority claims.',
							'Priority Document',
							false
						)
					],
					relatedOfficeActions: [
						'Acknowledgement and Accordance of Filing Date',
						'Notice of Incomplete Application'
					],
					note: null
				};
			}
			if (type === 'Trademark') {
				return {
					required: [
						req(
							'filing-tm-mark',
							'Clear Mark Representation',
							'High-resolution mark image submitted through eTMfile.',
							'Drawings',
							true
						),
						req(
							'filing-tm-form',
							'TM Application Form & Filing Receipt',
							'Accomplished trademark application form, Nice classes, and fee receipt.',
							'Formality',
							true
						)
					],
					optional: [
						req(
							'filing-tm-poa',
							'Signed Power of Attorney / SPA',
							'Appointment of trademark representative.',
							'Power of Attorney',
							false
						),
						req(
							'filing-tm-dau',
							'Declaration of Actual Use (DAU)',
							'Affidavit and evidence of actual commercial use of the mark.',
							'Declaration',
							false
						),
						req(
							'filing-tm-priority',
							'Priority Document',
							'Certified foreign trademark application for priority claim.',
							'Priority Document',
							false
						)
					],
					relatedOfficeActions: [
						'Acknowledgement and Accordance of Filing Date',
						'Notice of Incomplete Application'
					],
					note: null
				};
			}
			if (type === 'Copyright') {
				return {
					required: [
						req(
							'filing-cr-deposit',
							'Complete Deposit Copy of the Work',
							'Complete manuscript, source code, or high-resolution work deposit.',
							'Specification',
							true
						),
						req(
							'filing-cr-form',
							'Copyright Application Form & Filing Receipt',
							'Accomplished Bureau of Copyright form and official filing receipt.',
							'Formality',
							true
						)
					],
					optional: [
						req(
							'filing-cr-affidavit',
							'Notarized Affidavit of Ownership',
							'Sworn statement attesting authorship or copyright ownership.',
							'Declaration',
							false
						),
						req(
							'filing-cr-assignment',
							'Deed of Assignment / Publisher Certification',
							'Transfer of rights or publisher confirmation if applicant is not sole creator.',
							'Assignment',
							false
						)
					],
					relatedOfficeActions: ['Acknowledgement and Accordance of Filing Date'],
					note: null
				};
			}
			return {
				required: [
					req(
						'filing-spec',
						'Final Specification',
						'Finalized technical description prepared for eInventionFile / eUMfile.',
						'Specification',
						true
					),
					req(
						'filing-claims',
						'Final Claims',
						'Finalized patent or utility model claims defining scope of protection.',
						'Claims',
						true
					),
					req(
						'filing-form',
						'IPOPHL Filing Form & Official Receipt',
						'Request for grant/registration form and official filing fee receipt.',
						'Formality',
						true
					)
				],
				optional: [
					req(
						'filing-abstract',
						'Final Abstract',
						'Concise technical abstract submitted at filing.',
						'Abstract',
						false
					),
					req(
						'filing-drawings',
						'Formal Technical Drawings',
						'Formal drawings formatted to IPOPHL line/margin rules.',
						'Drawings',
						false
					),
					req(
						'filing-poa',
						'Signed Power of Attorney',
						'Appointment of agent when filed through a representative.',
						'Power of Attorney',
						false
					),
					req(
						'filing-assignment',
						'Deed of Assignment',
						'Executed assignment when the applicant differs from the inventor.',
						'Assignment',
						false
					),
					req(
						'filing-priority',
						'Certified Foreign Priority Document',
						'Certified copy of earliest priority filing under the Paris Convention.',
						'Priority Document',
						false
					)
				],
				relatedOfficeActions: [
					'Acknowledgement and Accordance of Filing Date',
					'Notice of Incomplete Application'
				],
				note: null
			};

		case 'Examination': {
			const optional: DocumentRequirement[] = [
				req(
					'exam-response',
					'Formal Response / Compliance Submission',
					'Written remarks, formality corrections, or Request for Substantive Examination.',
					'Formality',
					false
				)
			];
			if (type === 'Patent' || type === 'Utility Model') {
				optional.push(
					req(
						'exam-claims',
						'Amended Claims',
						'Marked-up or clean amended claims addressing examiner objections.',
						'Claims',
						false
					)
				);
			}
			optional.push(
				req(
					'exam-spec',
					'Amended Specification / Description',
					'Updated specification or goods/services amendments.',
					'Specification',
					false
				),
				req(
					'exam-client',
					'Client Instructions on Office Action',
					'Client review notes or authorization to file the response.',
					'Client Correspondence',
					false
				)
			);
			return {
				required: [
					req(
						'exam-oa',
						'IPOPHL Examination Report / Office Action',
						'Official formality, substantive, or registrability examination report.',
						'Official Action',
						true
					)
				],
				optional,
				relatedOfficeActions: EXAM_OFFICE_ACTIONS,
				note: null
			};
		}

		case 'Publication':
			if (type === 'Copyright') {
				return {
					required: [],
					optional: [
						req(
							'pub-cr-proof',
							'Proof of Publication / Publisher Certification',
							'Optional publication record for published works.',
							'Formality',
							false
						),
						req(
							'pub-cr-client',
							'Client Advisory',
							'Status update sent to the copyright holder.',
							'Client Correspondence',
							false
						)
					],
					relatedOfficeActions: [],
					note: 'Philippine copyright registrations do not undergo IPOPHL e-Gazette opposition publication.'
				};
			}
			return {
				required: [
					req(
						'pub-notice',
						'Notice of Publication / e-Gazette Proof',
						'Official Notice of Publication or IPOPHL e-Gazette extract.',
						'Official Action',
						true
					)
				],
				optional: [
					req(
						'pub-receipt',
						'Publication Fee Receipt / Early Publication Request',
						'Proof of publication fee payment or early publication filing.',
						'Formality',
						false
					),
					req(
						'pub-client',
						'Client Publication Advisory',
						'Client notification covering the third-party observation window.',
						'Client Correspondence',
						false
					)
				],
				relatedOfficeActions: ['Notice of Publication'],
				note: null
			};

		case 'Grant':
			if (type === 'Patent') {
				return {
					required: [
						req(
							'grant-lp-oa',
							'Notice of Allowance / Letters Patent Certificate',
							'Official Notice of Allowance or issued Letters Patent certificate.',
							'Official Action',
							true
						),
						req(
							'grant-lp-receipt',
							'Issuance & Final Fee Payment Receipt',
							'Proof of final issuance and second-publication fee settlement.',
							'Formality',
							true
						)
					],
					optional: [
						req(
							'grant-lp-decl',
							'Grant Compliance Declaration',
							'Signed final compliance statement or entity-size confirmation.',
							'Declaration',
							false
						),
						req(
							'grant-lp-client',
							'Client Grant Notice',
							'Advisory sent to the client with grant and annuity reminders.',
							'Client Correspondence',
							false
						)
					],
					relatedOfficeActions: [
						'Notice of Allowance',
						'Completion of Final Requirements',
						'Issuance of LP Certificate'
					],
					note: null
				};
			}
			if (type === 'Copyright') {
				return {
					required: [
						req(
							'grant-cr-cert',
							'Certificate of Copyright Registration and Deposit',
							'Official certificate issued by the IPOPHL Bureau of Copyright.',
							'Official Action',
							true
						)
					],
					optional: [
						req(
							'grant-cr-receipt',
							'Official Registration Fee Receipt',
							'Final registration fee payment confirmation.',
							'Formality',
							false
						)
					],
					relatedOfficeActions: ['Issuance of Registration Certificate'],
					note: null
				};
			}
			return {
				required: [
					req(
						'grant-reg-oa',
						'Notice of Allowance / Certificate of Registration',
						'Official Notice of Allowance or issued Certificate of Registration.',
						'Official Action',
						true
					)
				],
				optional: [
					req(
						'grant-reg-receipt',
						'Issuance / Registration Fee Receipt',
						'Official receipt for final issuance or registration fees.',
						'Formality',
						false
					),
					...(type === 'Trademark'
						? [
								req(
									'grant-tm-dau',
									'Declaration of Actual Use',
									'DAU maintenance filing supporting trademark registration.',
									'Declaration',
									false
								)
							]
						: []),
					req(
						'grant-reg-client',
						'Client Grant Advisory',
						'Client notification summarizing registration term and renewal dates.',
						'Client Correspondence',
						false
					)
				],
				relatedOfficeActions: [
					'Notice of Allowance',
					'Completion of Final Requirements',
					'Issuance of Registration Certificate'
				],
				note: null
			};

		case 'Completed':
			return {
				required: [],
				optional: [
					req(
						'completed-handover',
						'Final Handover / Transmittal Letter',
						'Transmittal letter confirming delivery of original certificates to the client.',
						'Client Correspondence',
						false
					),
					req(
						'completed-annuity',
						'Annual Fee / Maintenance Payment Receipt',
						'Initial annuity or post-registration maintenance fee receipt.',
						'Formality',
						false
					)
				],
				relatedOfficeActions: [
					'Notice to Pay Annual Fee',
					'Issuance of LP Certificate',
					'Issuance of Registration Certificate'
				],
				note: 'Certificates are already recorded at Grant; closing the case requires no additional mandatory uploads.'
			};
	}
}

export function evaluateDocumentRequirements(params: {
	currentStatus: ApplicationStatus;
	targetStatus: ApplicationStatus;
	inventionTypeName?: string | null;
	existingFiles: ExistingApplicationFile[];
	stagedCategories?: Iterable<FileCategory>;
}): RequirementCheckResult {
	const summary = getStatusDocumentRequirements(params.targetStatus, params.inventionTypeName);
	const enforced = isForwardStatusTransition(params.currentStatus, params.targetStatus);
	const stagedSet = new Set<FileCategory>(params.stagedCategories ?? []);

	const fulfilledByExisting: Record<string, ExistingApplicationFile[]> = {};
	for (const item of [...summary.required, ...summary.optional]) {
		fulfilledByExisting[item.id] = params.existingFiles.filter(
			(file) => file.category === item.category
		);
	}

	if (!enforced) {
		return {
			enforced: false,
			satisfied: true,
			missing: [],
			fulfilledByExisting
		};
	}

	const missing = summary.required.filter((item) => {
		const hasExisting = (fulfilledByExisting[item.id]?.length ?? 0) > 0;
		const hasStaged = stagedSet.has(item.category);
		return !hasExisting && !hasStaged;
	});

	return {
		enforced: true,
		satisfied: missing.length === 0,
		missing,
		fulfilledByExisting
	};
}

/** Sanity check helper exposed for tests to verify every category belongs to the DB enum. */
export function isValidRequirementCategory(category: FileCategory): boolean {
	return (FILE_CATEGORIES as readonly string[]).includes(category);
}
