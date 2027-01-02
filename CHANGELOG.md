# Changelog

All notable public changes to Order are recorded here.

Versioning and release governance are owned by `GW-DOC-PUBLIC-REPOSITORY-DELIVERY`.

## [Unreleased]

- Order 0.6.0 deploys a bundled CLI and daemon with a prebuilt UI. Build dependencies, Node and package caches stay outside the installed application.

- Order 0.6.0 renders chat and Readiness findings as Markdown. **Accept findings** applies the displayed revision across affected documents and starts a fresh assessment in the same conversation. Advancement remains explicit.

- Order 0.6.0 stores WorkItems and immutable lifecycle revisions in SQLite. Use `order backup --destination` and `order restore --bundle … --state-root` offline to preserve the database, evidence and historical Git objects. Keep predecessor roots separate. Installation and updates no longer take over Gateweft or convert old settings.

- The [checkout-only WorkItem migrator](README.md#migrate-git-native-workitems-offline) previews and converts the v7 layout from `a6b14b31` with its matching Project files into an inactive v8 backup. It refuses other editions and unprovable history without changing the originals. No staged upgrade, automatic import or transfer of execution authority is available.

- Distinguish selected revisions from proposed drafts. Reuse exact recorded file identities during read-only approval checks so unchanged verification scripts remain in the sign-off package.

- Keep human Return available for a stale approval package. Distinguish rechecking authority from returning to an earlier step and show the provider-run consequence before confirmation.

- Base all 22 Workbench skills on pinned upstream methods. Include the applicable procedures, worked examples and supporting material, with source and license notices kept outside agent instructions. Upgrades refresh unchanged shipped definitions while preserving local edits, project overrides and historical runs.

- Require complete proof bindings for new plans. Check every required citation before accepting a review and again at QA settlement. Collect inputs used only by selected operations during planning and readiness review, verify them at sign-off and detect subsequent changes. Patch for `release/v0.6.0`.

- Release shared operation keys after a skipped invocation settles. Keep competing commands blocked when termination is uncertain. Recover interrupted operations after proving the previous daemon's processes have stopped, without signaling a potentially reused process group ID. Patch for `release/v0.6.0`.

- Keep the Approval step's stale-authority notice visible during retries, including when no package has loaded. Identify material that differs from the readiness review using the same comparison that blocks sign-off. Share the package observation across Approval, Readiness and the context panel. Keep actions disabled while eligibility is uncertain. Show citations for the selected candidate, retain Markdown drafts through Save recovery and recognize current human acceptance even when no provider Run exists. Patch for `release/v0.6.0`.

- Complete R3 readiness from the recorded human ACCEPT decision when no provider conformance completion exists, without fabricating RunEvents; surface repository documentation Git status and actions in the Workbench. Release impact: minor; target: `release/v0.6.0`.

- Add signed operations and executable criterion proof so approved work runs unattended: role-limited command requests, disposable-copy and process custody, automatic recovery after repeated interruptions, exact reviewer evidence and read-only Workbench attribution. Extend strict schemas, provider admission, daemon recovery and QA settlement without new state tables, permissions or routes. Release impact: minor; target: `release/v0.6.0`.

- Carry an advisory R3 readiness return as a typed exact defective-artifact target so the human-approved Return preselects the owning stage and names the artifact to correct, avoiding wholesale upstream re-runs. Harden sign-off artifact-identity resolution for resumed campaigns and durable stage feedback across attempts. Release impact: minor; target: `release/v0.6.0`.

- Make authoring through readiness human-directed, with WorkItem-owned decisions, editable readiness and optional AI assistance. Preserve phases during edits/recovery, pause delivery for explicit human handback, and admit automation only after exact package approval. Target `release/v0.6.0`.

- Include signed package artifacts when presenting reached authoring phases for explicit delivery Return. Align the three remaining named legacy cases with human-owned decisions and recoverable publication, restoring strict compilation. Release impact: patch; target: `release/v0.6.0`.

- Reuse the canonical current artifact when creating or reopening a human phase draft, so readiness opens as editable current material instead of a duplicate historical snapshot. Release impact: patch; target: `release/v0.6.0`.

- Keep current readiness selected after Save using its exact canonical artifact readback, preserving deliberate historical inspection and the human-selected phase. Release impact: patch; target: `release/v0.6.0`.

- Exclude authority projections from the current lifecycle-document query and share its unsigned snapshot selection with draft creation, keeping each current document unambiguous. Release impact: patch; target: `release/v0.6.0`.

- Review the complete lifecycle transition inventory and human-control boundary in the WorkItem investigation, including provider consent/blocking defects, automatic authoring routes, R3 restrictions, recovery, and the handoff to automated implementation/QA. Documentation only; patch target `release/v0.6.0`.

- Resolve current Project instructions and model for every new pre-signoff STAGE recovery Run, preserving prior bindings and consent history. Scope Retry's adopted artifact to its exact predecessor or governing ACCEPT so another stage's adoption cannot block recovery. Release impact: patch; target: `release/v0.6.0`.

- Recover causally proved equivalent retained stage consents through their original accepted branch, including operationally failed attempts; preserve history, exact holds, the governing completion proof and current Workbench ownership. Expose Resume for the exact held predecessor after coherent history loads; keep conflicting consent nonproductive. Release impact: patch; target: `release/v0.6.0`.

- Classify a newly created OpenCode session's model or permission readback mismatch as a local productive-admission failure before prompt submission, retaining actual provider failures separately. Release impact: patch; target: `release/v0.6.0`.

- Refuse sign-off authority reconciliation while owned effects remain active or draining, rechecking drainage inside the return transaction. Release impact: patch; target: `release/v0.6.0`.

- Show the selected Acceptance finding's exact independent QA verdict, rationale and Reviewer evidence for the selected current or historical candidate; report unavailable assessment proof explicitly. Release impact: patch; target: `release/v0.6.0`.

- Remove the redundant Work request document header and place its Git action beside the Markdown controls, retaining source editing, contextual guidance and explicit Git review. Release impact: patch; target: `release/v0.6.0`.

- Define three bounded sub-agent work sets, source custody, corrective handoffs and minimal confirming checks in the existing closure plan; make the S/W/LEG index consume that dispatch owner. Documentation only; patch target `release/v0.6.0`.

- Require current configuration readback before another Project-model Save after an unconfirmed write; retain the selection and explicit Reload recovery. Release impact: patch; target: `release/v0.6.0`.

- Align repository engineering, targeted verification, agent guidance and delivery gates through their canonical operating, validation and minimum-change owners; retire the former certification workflow. Release impact: patch; target: `release/v0.6.0`.

- Preserve accepted conformance on exact daemon-owned shutdown aborts while retaining unrelated failures; verify fresh-process recovery and keep mounted Workbench current-Run observation active across successor gaps, without exposing controls before linked predecessor history is loaded or resetting historical selection. Release impact: patch; target: `release/v0.6.0`.

- Reject nonterminal provider output and ordinary human input during an unfinished human-accepted stage conformance; keep exact completion or lawful blocked recovery and never reinterpret matching required-input identity as new consent. Release impact: patch; target: `release/v0.6.0`.

- Atomically reject the current pending lifecycle draft when an admitted STAGE Cancel terminalizes its Run, preserving the accepted-conformance fence and the exact durable proposal/Run transaction; prove the correction with real HTTP and UI-adjacent regression checks. Release impact: patch; target: `release/v0.6.0`.

- Guard the one accepted-stage obligation through linked retirement, recovery and transition; reject forged lineage and mismatched outcome/identity. Offer only the exact human-accepted predecessor artifact to the conformance provider across linked Runs, including legacy schemas, and recheck that same identity at transactional settlement. Keep provider admission and Workbench controls on canonical custody. Release impact: patch; target: `release/v0.6.0`.

- Make VM-hosted UAT accessible from `order open` itself: a temporary private-interface HTTPS gateway serves the existing authenticated browser workflow by default; `--no-tunnel` preserves loopback-only bootstrap. Release impact: minor; target: `release/v0.6.0`.

- Correct clean-checkout and extracted-bundle installer bootstrap: resolve the shared OpenCode version policy without loading the application SDK before dependency installation; retain the runtime SDK integration and cover bare-checkout startup in the installer tests. Release impact: patch; target: `release/v0.6.0`.

- Verify one real 0.6.0 WorkItem end to end in the existing PV-EXECUTION certification, including exact persisted causal stage handoffs, signed execution and automatic QA, terminal replay refusal, and unmocked browser reload/historical inspection. No production lifecycle or test-only state-machine changes. Release impact: patch; target: `release/v0.6.0`.

- Exercise individually selectable canonical lifecycle transition, recovery and refusal cases plus the contiguous IDEA-to-verified-terminal path against the existing functional core; retain the existing API and productive integration qualification owners. Release impact: patch; target: `release/v0.6.0`.

- Resolve the 0.6.0 historical Run/new-v3 admission boundary, deterministic multi-witness model-provenance carrier bytes and retained shared v3 schema primitives in the canonical owner and existing D05/S/LEG/MIG tasks; no change to unsigned implementation authorization. Documentation only; patch target `release/v0.6.0`.

- Align the 0.6.0 Project instruction grammar, historical Run/diagnostic proof, operation-specific readiness, typed inspection/refusals and installer activation-before-commit order with the existing S/LEG/MIG implementation and verification owners; preserve separate authorization for unsigned implementation scope. Documentation only; patch target `release/v0.6.0`.

- Complete the December 9 state-machine and API remediation: durable stage continuation and restart, retained-history anchorless atomic Save successor, scoped Save custody and exact HTTP/Workbench ingress, with focused API-T01–T06 proof. Release impact: patch; target: `release/v0.6.0`.

- Clarify the focused post-UAT coordinator-only role, direct authority-grounded worker dispatch and producer-consumer handoff, including coding, Workbench component and theme requirements. Documentation only; patch target `release/v0.6.0`.

- Streamline post-UAT coordination: delegate exact-case dispatch to the verification lead, reuse unchanged proof and remove per-case approvals and duplicate handoff/review obligations. Documentation only; patch target `release/v0.6.0`.

- Define exclusive parallel post-UAT coordinator lanes, shared-file handoffs and independently selectable focused test allocations; restrict execution to IC/VL-controlled exact cases. Documentation only; patch target `release/v0.6.0`.

- Complete targeted December 6 post-UAT documentation corrections: correlated proposal identity, read-only adoption eligibility and nonmutating rejection, retained feedback proof, role-aware Activity, exact initial Skill references and competency-based qualification. Documentation only; patch target `release/v0.6.0`.

- Close the December 6 post-UAT dispatch-readiness review: align exact affected-candidate handoff criteria, retained verification status, bounded Skill library source qualification and historical coordinator handoff with the focused implementation plan. Documentation only; patch target `release/v0.6.0`.

- Align December 6 UAT requirements, solution design, implementation ownership and focused verification; reconcile canonical proposal and context-bound provider admission, retained request proof and reviewed Skill library packaging. Documentation only; patch target `release/v0.6.0`.

- Govern lifecycle-wide deterministic admission and human-decision continuity through PLAN/R3, Approval, Builder/checkpoints, independent review/remediation and Acceptance; align focused verification with complete-batch and exact evidence admission. Documentation only; patch target `release/v0.6.0`.

- Complete proposal-approval automation design: deterministic admission before actionable review, exact human adoption settlement and safe nonmutating dismissal of malformed retained pending proposals; distinguish later conformance failure from approved document content. Documentation only; patch target `release/v0.6.0`.

- Integrate December 6 UAT Activity/Dialogue/Approval/Execution/Acceptance continuity, workflow Settings and reviewed skill library, and stage-specific lifecycle proposal output correction into the existing targeted implementation/verification track; retain canonical proposal admission and historical evidence. Documentation and exact scope-sensor alignment only; patch target `release/v0.6.0`.

- Define the unified, filterable Run Activity chronology and compact event-specific presentation across Dialogue and Implementation; preserve exact event/inspection identity, live reading continuity and canonical event contracts. Documentation only; patch target `release/v0.6.0`.

- Correct workflow Settings and curated skill-library functional/technical designs; specify stable live observation, command continuity and non-obstructing Dialogue composition for December 6 UAT defects. Documentation only; patch target `release/v0.6.0`.

- Preserve deterministic SOURCE recovery identity for archive-marker publication/removal uncertainty; use the shared publication owner's verified readback and exercise both marker synchronization-failure paths. Release impact: patch; target: `release/v0.6.0`.

- Exercise exact-id source creation, body/full-source Save, title Save and archive/restore settlement recovery after real post-publication database rollback; verify no replay, duplicate registration or unrelated-root effect. Release impact: patch; target: `release/v0.6.0`.

- End PV-APPROVAL at the actual rendered signed idle EXECUTION boundary per the coverage audit; compare persisted prospective and immutable signed material identities rather than falsely requiring equal snapshot IDs, preserve the signed-baseline and criterion checks, and leave the stale QA observation assertion with PV-QA. Release impact: patch; target: `release/v0.6.0`.

- Align the shared productive authoring journey with exact linked post-adoption Continue; assert pre-effect refusal of stale session input, exact predecessor retirement and retained stage lineage instead of manufacturing a failed or independently restarted Run. Release impact: patch; target: `release/v0.6.0`.

- Isolate provider-origin failure probes to their selected certification identities or the existing full evidence scope; preserve actual configured-model absence at the bounded catalogue-admission deadline without issuing an expired transport request or attaching an unconfigured Drive scenario. Require observed configured-model absence rather than accepting a deadline with no catalogue observation; retain the negative assertions and actual startup diagnostics. Release impact: patch; target: `release/v0.6.0`.

- Correct document-root migration and exact source recovery so reconciliation consumes its already-held root-wide claim rather than rejecting itself; admit coherent isolated roots only through exact recovery while retaining ordinary mutation and competing-claim refusal, and recover missing lifecycle draft snapshots without repeating settled source transitions. Report the actual post-commit failure and proved root. Release impact: patch; target: `release/v0.6.0`.

- Exercise positive exact-package Approval sign-off through the real rendered form in the existing PV-APPROVAL certification; verify the actual submitted package/operator and canonical returned Approval, with case-local browser provisioning and confirmed HTTP drainage. Release impact: patch; target: `release/v0.6.0`.

- Keep a coherent current proposal primary during ancillary observation convergence without relaxing mutation eligibility; retain exact stage, Run, proposal and rendered-state evidence on failed proposal certification. Release impact: patch; target: `release/v0.6.0`.

- Direct the T09-qualified 0.6.0 candidate to the existing development installation for T10 validation; remove the separate isolated-installation handoff prerequisite while retaining automated proof and final acceptance obligations. Documentation only; target: `release/v0.6.0`.

- Guard STAGE interaction against independently refreshed Run/input-event observations before deriving mutation eligibility, retain actual observation-error feedback, correct causal Activity dialogue ordering, restore full-height Skills/Workflows Markdown editing with responsive conditional selectors, hide raw configuration hashes from ordinary editing surfaces, project affected retained work for the exact selected assignment and pending model selection without modifying admitted chains, and preserve structured provider quota/status details in the existing diagnostic message. Release impact: patch; target: `release/v0.6.0`.

- Strengthen matched-control proof with a restored, drained two-WorkItem/four-task pre-signoff workload, live claim/session/request barriers, actual task overlap, independent candidate and gate evidence, signed project-authority bytes and distinct broad/selected versus prior/enriched method controls. Remove conflicting whole-case and matched-phase timers; retain operation watchdogs, fail-closed cleanup and live phase diagnostics. Correlate terminal execution intervals and immutable prepared/submitted evidence to the independently read back live admission instead of the retired Builder session pointer. Wait for exact QA copy admission after independent source reconciliation, retrying only explicit pre-admission mutation refusal with unchanged authority. Execute the capacity pair independently on same-root and distinct-project/root seeds, with per-Approval committed custody and isolated replay evidence. Release impact: patch; target: `release/v0.6.0`; exact-candidate qualification requires executed evidence.

- Pin the OpenCode integration contract to exact v2.4.4 across the client, runtime, CI and certification harness; retain exact provider/model admission and case-local evidence checks. Release impact: patch; target: `release/v0.6.0`.

- Add independently selectable verification of all 22 governed instruction assignments, including exact prompt/skill bytes, ordered conditional selection, and unrelated-concern exclusion. Release impact: patch; target: `release/v0.6.0`.

- Cover code-owned PLAN/R3 decomposition questions after editable method changes, independent and coupled task sign-off, and exact R3 return routes for invalid task decompositions using controlled provider requests. Release impact: patch; target: `release/v0.6.0`.

- Preserve a mounted master-detail content slot through responsive navigation changes and a scroll-owned Settings editor canvas with a usable minimum body at constrained sizes; provision the Settings Save regression's isolated simulated account, enabled catalog and exact conditional-selector project. Preserve the daemon's account-control exclusion, distinguish an unchanged-hash admission refusal from a stale draft, and recognize the accepted skill Save identity. Route Settings WorkItem cache invalidation through the canonical query-key owner. Release impact: patch; target: `release/v0.6.0`.

- Preserve Markdown editor draft and settlement-required state across lifecycle ArtifactRef refreshes, synchronize the existing navigation guard with the rendered dirty state, and isolate the directly affected browser fixture with fresh case-owned state and addresses, explicit case-owned seed/control selection for all browser cases with phase-local rendered capture setup, declaration-time capture exclusion, page/request origin and token readback, and fail-closed child-group cleanup under T07. Release impact: patch; target: `release/v0.6.0`.
- Release state-root custody before direct setup reconfiguration in the installed certification producer. Release impact: patch; target: `release/v0.6.0`.
- Use the explicit terminal Run predecessor contract for certification retries after provider failure or restart. Release impact: patch; target: `release/v0.6.0`.

- Implement the first integrated 0.6.0 remediation slice: strict source-settlement diagnostics shared by the documentation commit owner and HTTP/read-only diagnostic boundaries, stage-completion rationale admission, measured Workbench containment/layout corrections, and focused core verification cases. Release impact: patch; target: `release/v0.6.0`; remaining UAT implementation, exact-candidate verification and installed qualification are outstanding.

- Specify integrated December 1 UAT and F01–F06 remediation: proposal/dialogue and workflow progression, visual/Settings corrections, concurrent task and recovery ownership, retained authority/method/model custody, signed-context selection and migration isolation. Allocate exact-case regression, actual installed and matched qualification proof. Consolidate current implementation and verification instructions in the integrated PLAN; preserve signed history. Release impact: patch; target: `release/v0.6.0`; no completed implementation or test PASS claimed.

- Remove elapsed-time pass conditions from test cases and the required-case runner: cases prove their propositions or fail, with no per-case timeout arguments or runner timeout field; the remaining web-server timeout is fixture provisioning only. Exclude mutable task state from ordinary execution context identity so admission and reconstruction hash the same immutable signed task.

- Add F06 per-assignment model selection: an optional exact model reference per existing instruction assignment inherits the centralized default, is retained with the causal chain's method binding, is bound to the admitted provider session before prompt text is sent, and is projected read-only in Settings and selected-Run inspection. D05.7 remains byte-exact at 12 skills / 13 prompts / 22 assignments.

- Derive aggregate execution blocking from current task facts so task-local failures and cancellations no longer block independent approved work; prefer WorkItems with no admitted task during refill, resolve the selected task's actual blocker class on Resume, narrow retained Order authority by baseline-resolved ranges and compare ordinary Run context hashes before invocation.
- Show exact retained method binding and prepared/confirmed/unconfirmed turn evidence in the existing Technical Context, and observe concurrent task activity in the existing Workbench queue without per-row Run/event reads.
- Make required certification cases independently executable with case-local evidence scope and individual reports, remove compulsory omnibus scenario execution, add migration identities, and derive browser fixture addresses/state per invocation while preserving the unfiltered full-gate proof.

- Bind immutable instruction methods at stage-attempt and first-admitted-task admission as Run-scoped Order evidence, retain root binding references across retries, role transitions, QA correction and restart, consume only the retained method bytes at prompt construction, and capture exact Order-submitted request bytes with prepared/confirmed/unconfirmed evidence at the actual provider transport boundary. Enforce fixed shipped instruction IDs and assignment keys on every save and admission, and hash fresh-install configuration identity over exact shipped file bytes.
- Correct PR release-metadata classification so the governed campaign integration PR is verified under the ordinary-PR contract (version unchanged, CHANGELOG delta and required PR metadata) without weakening release-PR gates or changing package version.

- Implement bounded four-slot concurrent ExecutionTask admission with exact task-ID-keyed drives, per-WorkItem refill fairness, capacity fencing, short decision-only tick ownership and deterministic shutdown drain. Task-local drives do not retarget or cancel unrelated approved work; existing execution tests were migrated to the new dispatch contract with additional overlap, refill and isolation proof.
- Wire selected workflow prompts and discipline skills into stage and execution prompts from immutable signed facts, label managed method text as non-authority methodology, and narrow the rendered canonical source selection to verified signed members while full-closure protection, permissions and context identity remain unchanged.
- Extend PLAN and R3 with generated, code-owned task independence and concurrent-isolation questions using the existing signed task contract; amend only contrary serial-only canonical propositions. Extend the existing Workbench with per-task state observation, exact eligible-task Start/Run Cancel and exact task-scoped Resume.
- Add standalone exact-case selection to the required verification harness with case-local state, bounded timeout and individual evidence, removing forced cross-case evidence coupling while retaining the unfiltered complete-gate entry point and strict report validation.
- Ship the exact D05.7 application-wide instruction resource (12 discipline skills, 13 step prompts, 22 assignments), enriched with independently authored defect investigation, invariant/interleaving, assertion-quality, adversarial review and delivery/document methodologies and exact specialist assignments ([source provenance](docs/order/work-items/work_1b6f557c-689e-4f51-9b20-7e9bbd7a3e05/research.md#default-content-selection-and-qualification)); retain strict P6 configuration schemas, pure required/conditional selection, atomic state-root storage with expected-hash save, browser Skills/Workflows Settings surfaces and whole-document conflict handling. Managed method text is labelled non-authority methodology; npm/OpenCode permissions and canonical authority are unchanged.
- Define the mandatory post-UAT 0.6.0 parallel execution and governed instruction addendum: concurrent task admission/lifecycle, baseline-independent planning, minimum task context, existing Workbench controls, independently editable workflow prompts/discipline skills and exact invocation evidence. Document implementation and verification scope; no production change or sign-off claimed.
- Specify post-UAT parallel source batches, final-only executable verification, exact standalone test selection and case-local configuration with script-only aggregation and complete-gate evidence.
- Designate release/v0.6.0 as the exclusive remaining campaign working branch; prohibit additional campaign branches and stacked PRs, retaining final verified public PR delivery.
- Require concise, unique-anchor documentation replacements and complete pre-commit audits, with mandatory atomic Git Data API change sets in remote editing environments.

- Reconstruct the compact Workbench header, guarded Project navigation/switching and exact document-oriented proposal review, preserving safe structured Markdown, exact byte/patch and independent mutation admission.
- Resolve applicable Order framework authority independently of adopter project authority with source-aware identity, retained pins, immutable custody, project-only mutation/scope and transactional SQLite v4→v5 continuity. Preserve historical signed evidence.
- Correct operation-specific readiness, guided local Git identity and repository setup/recovery; bind productive provider and account control to pinned location, startup, credential, namespace and session law.
- Extend required certification with actual pinned provider, installed-product, browser, migration, gate and command-boundary scenarios; fail closed on absent/incomplete proof, bind exact candidate and release retry policy, preserve original campaign scope/ancestry fitness.
- Reconcile the dedicated UAT requirements, design, implementation and evidence at their owners. Final exact-candidate verification, installation and independent QA remain outstanding; no acceptance or release claimed.

- Keep native keyboard focus within the visible workflow-rail scrollport at constrained widths using the existing rail stylesheet; preserve cell geometry, manual scrolling and historical/current selection semantics.
- Keep Dialogue supporting material actions compact with the existing named icon-action primitive; preserve readable identity and exact inspection/return behavior.
- Distinguish read, split, dirty and canonical-conflict document reference states and actual Dialogue transcript/action roles, including the Research return after source drift and viewport-contained composer.

- Add focused integrated keyboard reach investigations for the existing constrained-width workflow rail and global toolbar, recording actual clipping, focus and historical/current selection without changing visual composition or protected owners.
- Bind Settings frame, unavailable model and explicit diagnostics comparison states to their actual rendered fixture semantics; remove the false ready/available reference comparison while preserving the reference atlas as derived evidence.

- Bind documentation-Git confirmation and commit to the exact reviewed canonical status rather than a refreshed query; present branch, repository-local author and changed governed paths in human-facing consent, retaining exact reviewed identity after conflict.
- Correct mislabeled archive light-theme captures and require runtime theme identity at rendered capture. Replace generic derived Settings and confirmation reference content with their DESIGN-specific fields, consequences and admitted actions without changing production Workbench chrome.

- Share exact current Acceptance identity admission between candidate-proof observation and explicit stale-source reconciliation, preserving proof-specific task coherence and source recovery without candidate proof. Verify stale identity rejection and immutable historical review evidence.

- Keep the historical-observation fault fixture consistent for the full browser-test context lifetime, including cached Approval polling and mutation invalidation; preserve strict unexpected-runtime-error checks.

- Guard retest finding changes against transferring unsaved dispositions, project exact failed and successful QA assessments from admitted submission lineage, and isolate selected Approval history failures from current Acceptance.

- Preserve exact historical Acceptance verdict and finding-state meaning, expose admitted follow-up WorkItems and exact inspection return focus, identify pending dirty-navigation targets, and align the derived Approval task-detail reference with signed task semantics.

- Correct the Acceptance browser and rendered-evidence task-selector word boundary so the required signed member and proof-refresh assertions exercise the actual accessible control.

- Preserve the exact selected signed Acceptance task/finding labels and draft during proof refresh without restoring mutation admission; drain the held browser proof request before route teardown and require the declared runtime verdict, selected member and error/draft evidence at capture time across responsive and theme variants.

- Preserve exact Acceptance evidence inspection and return focus during background proof refresh while keeping current mutations fail-closed. Restore focus when the originating control is actually mounted, without stealing later operator focus; certify the held-refresh interaction and canonical proof identity.

- Complete Native Acceptance member and criterion evidence inspection, explicit Changes/Independent validation/Manual test copy resources, no-change proof, exact historical return and focus, and explicit submission, retest and final decision context. Extend browser certification for current, historical, mixed and missing-proof cases.

- Use the canonical deterministic JSON owner for Acceptance identity rechecks at command commit, consistent with authority observation.

- Reconcile protected PLAN inspection, lifecycle serialization and terminal linked-remediation dependency ownership with exact named-import enforcement.

- Resolve a fresh prospective Approval identity before binding or requesting its exact document closure. Keep observed closure cache keys separate from current-package invalidation and prove revisiting a cached superseded package does not request stale authority or expose sign-off.

- Reuse the canonical linked-remediation eligibility predicate for all schema-admitted terminal investigation and audit outcomes, including duplicate and already-satisfied results.

- Keep the entire canonical ten-stage Workbench rail in one row at wide viewports, retaining scrollable constrained recomposition. Refresh Acceptance proof against the current persisted sequence after mutation instead of re-fetching obsolete proof.

- Extend integrated certification with semantic primary-composition negative fixtures, four effective-theme component-role checks and direct terminal Investigation/Audit no-delivery evidence.

- Correct native QA reviewer validation-boundary admission: prove the exact prior candidate and persisted submission/start lineage, then derive only the new attempt's V0–V7 boundary. Prevent ambiguous Queue title selection in multi-candidate fixtures.

- Certify the complete failed-then-recovered verification chronology and the canonical task-validation label in ordinary browser regression.

- Exercise native Acceptance queued/correction/retest, mixed no-change challenge, historical return, real isolated-copy, loading and error interactions; require exact medium comparison evidence for every Acceptance and dependent state. Use signed-work terminology for root relocation guards.

- Add signed deterministic correction, mixed-task, retest and isolated-copy fixture histories for native Acceptance coverage.

- Add the exact selected Acceptance identity group to the existing Context owner, sharing Review round selection. Extend integrated captures for Queue, identity, Context, signed Approval/document, original evidence and terminal provenance.

- Prove Settings draft, destructive confirmation and pending OpenCode login focus/identity continuity through wide, medium and narrow recomposition without a second login command.

- Bind Complete result material to the exact admitted terminal Research output and final signed candidate membership, rejecting partial or cross-Run proof and avoiding duplicate Result actions. Distinguish admitted no-change intent without implying approval.

- Add isolated actual signed source drift, material drift and missing-evidence browser fixtures, verifying typed proof diagnostics and the exact recovery form while ordinary Acceptance mutation is suppressed.

- Suspend the Acceptance review task panel during destructive discard confirmation, retaining its draft on cancellation; use the actual AlertDialog accessibility role and prove cancel/resume/discard in browser coverage.

- Exercise report, withdrawal, submission and historical human acceptance through the dedicated signed runtime fixture; retain strict native phase identity, scope, actual medium evidence and exact PR run provenance checks.

- Extend permanent rendered phase dispatch and diagnostic coverage to native Acceptance, with exact-state fail-closed certification and actual signed-fixture navigation/form captures. Remaining Acceptance variants and integrated dependent states require implementation and proof.

- Preserve queued Acceptance admission failure semantics through the existing authority observation owner instead of a forbidden execution-to-source dependency.

- Integrate the retained native Acceptance lifecycle, typed review events, v4 persistence/migration, execution/recovery and Workbench consumer candidate under renewed T1 authority; extend the existing signed artifact observation with exact task/criterion resolution, retaining historical read and current proof independence. Phase certification remains required.

- Record targeted R3 for the amended 0.6.0 specification after integrated alignment; preserve prior local evidence and require a separate exact-package authorization before remaining implementation.

- Consolidate G-F41/G-F42 definition revalidation into one impact review; retain unaffected evidence and verify the actual scope, dependencies and downstream proof without repeating unchanged audits.

- Clarify minimum-change verification: test the actual change, material producer/carrier/consumer dependencies and side effects; retain unaffected evidence, and do not turn non-blocking findings or identity-only changes into repeated semantic review. Preserve mandatory signed admission and final certification.

- Amend the existing signed Approval artifact observation for exact task/criterion document selection, and reconcile the one excluded SettingsLayout continuity path through the upstream 62-path/58-exclusion forecast, compiled PLAN and protected scope sensor before renewed sign-off.

- Suspend the exact 0.6.0 T1 authorization and reopen package evidence binding after signed criterion consumption and excluded Settings-path defects were identified; preserve the isolated Acceptance implementation and prior evidence pending governed upstream reconciliation.

- Establish settled theme-control paint before browser contrast certification; preserve the 4.5 minimum and all appearance behavior checks.

- Reconcile residual campaign-control HUX progression language with autonomous signed execution and independent phase-local QA; retain final explicit operator acceptance and unchanged T1.

- Remove the residual intermediate operator-milestone instruction from normal signed execution; distinguish historical installer proof scope from current v4 Acceptance proof without changing T1.

- Repair the exact R1/P3 basis references in R2 and recompile its downstream DESIGN/PLAN/reference identities; preserve functional semantics and T1 scope.

- Reconcile the three Workbench reference viewport classes with signed comparison proof, and correct the protected authorization sensor to the current 61-path/59-exclusion T1 package; no runtime or scope change.

- Correct the existing Workbench reference responsive and QA modal/status anatomy; verify the existing Acceptance and dependent-state comparison matrix without adding surfaces or production scope.

- Bind failed human retest observations and evidence to the exact subsequent QA submission, reviewer context and existing certification; preserve original reports and the signed task/renderer scope.

- Correct native Acceptance and dependent Workbench comparison fixtures to preserve exact candidate membership, current/historical action and proof, correction rail and task state, existing inspection returns and signed repository command feedback; no new UI surface, primitive or runtime scope.

- Reconcile the canonical automatic task-admission contract with native Acceptance correction: one existing ordered scan, direct QA reviewer admission and exact negative proof, without runtime changes or task-scope expansion.

- Clarify shared stale-authority presentation versus pure Acceptance command dispatch; extend the existing Acceptance reference surface with source-return and reopened-finding proof variants without changing task scope or protected verification.

- Reconcile the full Acceptance source-return, pure recovery dispatch, immutable QA context, ordinary V4 failure and finding-retest evidence chains against their existing canonical owners; bind the functional/design/PLAN and exact proof obligations without changing T1 scope or protected sensors.

- Close the Acceptance current-proof observation and exact source/material reconciliation contracts using existing canonical carriers, error shape and scoped owners; preserve independent history, no automatic signed return, and existing T1 scope.

- Bind the newly corrected FR092 signed repository-disconnect obligation to T1's acceptanceRefs; retain the exact existing scope and verification sensor.

- Reconcile direct QA replay candidate lineage, mixed-set last-no-op completion, signed source freshness and repository disconnect/document-root admission with native Acceptance authority; correct FR092/093 evidence and task/proof allocation. Existing 61-path T1, 59 exclusions and protected sensors are unchanged; no production mutation or authorization.

- Reconcile inherited exact authority context, durable-decision and proposal-adoption mechanisms with the Acceptance specification; require current-Approval automatic task admission and negative signed documentation-Git proof. No new production scope or authorization.

- Reconcile inherited installer custody evidence and specify exact stopped SQLite v3-to-v4 migration rollback through existing archive/compensation ownership; no new scope or implementation authorization.

- Replace serial 0.6.0 package revalidation with one integrated evidence/correction/review milestone, preserving complete semantic audit coverage, exact bindings, gate prerequisites and independent readiness. Explicitly retain H4 and distinguish first-time pair sequencing and evidence recording from integrated publication; include native Acceptance and applicable completion alternatives in H2's authority-driven product walkthrough.

- Reconcile native Acceptance stable requirement evidence and public product-language obligations across R1–PLAN without changing the signed task forecast.

- Refresh the derived Workbench reference DESIGN binding after the inherited-source reconciliation; the 38 surface contracts and atlas remain unchanged.

- Reconcile inherited installer and Approval capabilities across the 0.6.0 R1–PLAN trace, remove repeated reach mutation instructions, refresh compiled source bindings and record the outstanding browser verification failure.

- Reconcile the 0.6.0 research reach-history facts and ten-stage rail requirement with the inherited canonical completion-admission implementation; retain native Acceptance and consumer verification obligations.

- Reconcile IA26 final rendered proof with the ten-stage, 38-surface Acceptance cutover and record targeted campaign impact evidence for inherited reach, Approval and installer capabilities.

- Revalidate the 0.6.0 campaign foundation and concern inventory against the successful exact-candidate CI, recording G0/G1 closure and native Acceptance coverage in the canonical registers.

- Verify both manifest custody publications in the exact-target setup fixture (exclusive creation before identity observation, then identified custody), without serializing filesystem BigInt identities.

- Reconcile the existing exact-target setup regression fixture with the manifest custody callback: serialize its asserted path only, retaining the no-prompt, manifest and configuration assertions and the production BigInt custody identity.

- Extend the authority-only concern inventory to native Acceptance and enforce exact canonical lifecycle-stage coverage in the existing pre-sign-off fitness sensor.

- Restore the mandatory signed task-block version discriminator and prove PLAN admission using the existing canonical parser and current v2 task policy in pre-sign-off fitness.

- Admit the existing 0.6.0 stacked Workbench integration target to the permanent exact-candidate PR Verification trigger under repository delivery §10; retain all gates and retire the target when supporting integration concludes.

- Reconcile native Acceptance identity generation and candidate hash ownership with the existing canonical UUID/crypto boundary; admit only the proven existing shell runtime path into the revised 61-path design candidate and rebind the protected scope sensor and derived reference authority.

- Reconcile the 60-path PLAN governance, native Acceptance recovery exceptions and exact phase-local IA38/IA39 evidence dispatch and independent QA checkpoints before renewed 0.6.0 readiness; no scope or execution authorization change.

- Resolve native Acceptance at the existing P3/P4/P6 and R2/DESIGN owners: exact selection, state/action precedence, individual datum and form contracts, dependent surfaces and existing component API realization; bind the expanded comparison states and IA35–IA39 proof to the compiled PLAN without granting execution authority.

- Reconcile the native Acceptance package-fitness assertions, authority-derived 38-surface reference target, scenario 47 proof allocation and exact R1 source evidence before renewed 0.6.0 readiness; invalidate superseded review bindings without granting authorization.

- Integrate native final Acceptance into the 0.6.0 lifecycle, review-event, state/command, cross-feature guard, migration and Workbench design; extend task/proof integration without implementation authorization.

- Align 0.6.0 R2/DESIGN/PLAN and campaign progression with one exact-package sign-off, autonomous independent QA and bounded remediation through verified candidate closeout, followed by consolidated final operator acceptance; retain all existing evidence and scope obligations.

- Resolve exact Workbench package/document/task selection, R3 verdict, current-owner navigation and required-input composition at the existing P6/DESIGN/PLAN owners; preserve the 48-path forecast and rebind derived comparison evidence.

- Require the shared exact STAGE completion/conformance admission at downstream authority and R3 sign-off reads; validate Approval root ownership, render exact current decision-coverage material, and reject dangling proposal target symlinks. Extend the exact paired admission to browser document conformance and historical candidate selection; keep unpromoted browser document fixtures as drafts and correct lifecycle regression fixtures (Wave 1 proposal).

- Establish installer-created project manifest custody at exclusive descriptor creation, verify exact file/root identity and bytes before validation and commit, and compensate through the existing project owner; state the supported maintenance boundary before installation effects. Add actual transaction fault cases for early write/fsync failure, replacement, mode drift and failed removal. Preserve SQLite state-root and primary-file identity across admitted writer transitions; recheck archived originals and candidate custody before commit. Bind quiesced candidate digests, reject aliased or missing pre-writer sidecars, and preserve legitimate shutdown evolution. Extend transaction fault coverage for exclusive open, descriptor observation/close, root drift, failed absence proof, validation enumeration failure, incompatible existing/legacy manifests and writer transitions. Retain unarchived current/fresh namespace custody without altering rollback policy; exercise the real repository-native v2 migration in the installer, including rejection and activation rollback (IA25/REV-F11 proposal).

- Harden the process-group cancellation/timeout fixture by publishing the descendant PID atomically, rejecting invalid PIDs and proving the descendant exists before explicit cancellation; preserve the existing mandatory termination assertions (G-F39). Exact-candidate verification remains required.

- Specify installer-created manifest custody at the existing project shell owner and the supported sole-writer maintenance boundary; revise the exact 0.6.0 forecast and proof package for REV-F11 without changing production source. Preserve actual shared default-branch campaign ancestry proof when verifying stacked candidates.

- Rebind derived Workbench reference evidence to the corrected DESIGN and synchronize the exact IA25 trace assertion during REV-F10 revalidation.

- Return IA25 upstream for the exact two omitted installer regression-fixture owners; synchronize the 47-path DESIGN/PLAN forecast and protected pre-signoff scope sensor, preserve 68 exclusions, and require renewed exact-package review and authorization (REV-F10).

- Reopen the real Create dialog after theme changes in phase-local proof rather than interacting through its modal boundary.

- Dispatch seven independent signed rendered phase scenarios before ordinary browser verification, publish their exact candidate and phase evidence even on failure, and retain full diagnostics and exhaustive IA26 (IA20/IA26 verification preparation).

- Share exact schema-admitted terminal R1 artifact selection and reject ambiguous terminal provenance in the observational Approval boundary (IA17).

- Keep installer archive regression proof within the signed installer test owner. Defer guided-admission API changes pending resolution of the existing out-of-scope shell test contract; do not introduce implicit established-installation admission.

- Record exact original SQLite archive membership and perform path-specific reverse compensation without deleting a candidate whose required original is unproven (IA25 archive slice).

- Add invocation-local no-follow configuration snapshot, private exact recovery copy, publication identity callback and guarded restoration in the canonical config shell owner (IA25 custody slice).

- Add the installed setup owner's canonical authenticated loopback readiness observation, exact GET-only Bearer admission, and safe fresh/update readiness reporting (IA25 transport slice).

- Consume exact current/final Approval identity in workspace task ownership and invalidate the canonical Approval queries on lifecycle mutations (IA17).

- Expose canonical observational current/final Approval, history and immutable signed membership routes with typed browser query clients (IA17).

- Require same-Run completed STAGE and subsequent matching conformance evidence for historical stage reach (IA17).

- Use the existing source catalog's admitted R1 terminal outcomes for completed Investigation/Audit remediation parents, including DUPLICATE and ALREADY_SATISFIED, while retaining same-project delivery-only lineage (IA11).

- Supply exact owning-stage durable decision and adoption history across attempts to stage conformance, requiring coverage in current canonical material rather than treating prior answers or unrelated adoption as authority (IA04).

- Require exact reverse reconstruction and forward replay before interrupted proposal adoption is reconciled; enforce its canonical target and recorded durable intent (IA03).

- Bind current-v2 lifecycle context and conformance to exact upstream and producing-output authority declarations, including structured R2/PLAN refs, and require a fresh productive turn when newly declared material changes the context (IA02).

- Begin IA02 productive-context integration: resolve additive current-v2 stage declarations and their transitive dependencies in canonical precedence order, with exact pinned-header parsing and retained-v1 isolation.

- Add strict optional project stage-authority declarations and exact reference-dependency closure in the existing pure governance resolver (IA01); productive stage integration remains IA02.

- Correct 0.6.0 campaign fitness to preserve frozen reviewed-input evidence while validating explicitly authorized candidate scope, and freeze the final changelog before exhaustive rendered acceptance; no implementation authorization or rendered acceptance inferred.

- Close targeted Order 0.6.0 REV-F07 PLAN, vertical alignment and independent readiness review for the exact repository campaign execution boundary; native checkpoint and terminal semantics remain unchanged, with operator authorization and final implementation evidence separate.

- Correct REV-F07 by separating native gateId-only checkpoints from independently published PR phase evidence; require exact candidate handoff and explicit operator continuation while retaining the six signed gates, scope and exhaustive final proof.

- Reopen 0.6.0 readiness for REV-F07: the parameterized phase-evidence invocation is not expressible by the native signed gate checkpoint contract.

- Record the exact-package 0.6.0 readiness review following targeted PLAN and vertical alignment revalidation of REV-F04–F06; retain separate operator authorization and full implementation verification boundaries.

- Specify shell-invariant versus global consumer acceptance and deterministic independent signed phase capture invocation (REV-F05/F06), retaining exhaustive final proof and the unchanged T1 scope.

- Record targeted 0.6.0 PLAN revalidation counterexamples for shared-shell acceptance and independent signed evidence invocation (REV-F05/F06).

- Specify independent signed phase-local and Priority-0 rendered evidence execution, preserve terminal exhaustive verification, and reopen the affected readiness interfaces (REV-F04).

- Reopen Order 0.6.0 specification readiness for targeted HUX progression, bounded prerequisites and forecast consistency review (REV-F01–F03); correct phase-local versus global HUX acceptance, separate bounded baseline preflight from signed predecessors, and reconcile the 45-path DESIGN count without production mutation.

- Record fresh independent 0.6.0 R3 readiness verdict for the corrected exact package; operator authorization remains outstanding.

- Close targeted 0.6.0 final alignment after independent R3-F01–F04 corrections; retain independent R3 and operator authorization boundary.

- Revalidate the affected R3 installer factual, functional, technical and PLAN pair audits against the exact green-architecture correction; preserve 43 retained evidence bodies. Formal ALIGN remains separate.

- Match the existing installer trace fitness assertions to the strengthened strict-presence and no-publication proof clauses.

- Reconcile the R3 correction's strict config-read and quiescence instructions with the earlier F7 sequence; preserve exact publication identity and pre-effect recovery custody.

- Reconcile the two stale closeout-module scope counts and compiled PLAN binding with the exact 45-path candidate.

- Specify R3-F01–F03 guided root-first recovery, verified service quiescence and exact canonical config snapshot/publication/restore custody; narrowly add the existing config owner (45 paths/68 exclusions) and preserve historical UI rejection evidence without obsolete authorization. No production code changes.

- Record independent R3 rejection and reopen the affected installation/recovery specification and integrated proof obligations; no production mutation or authorization.

- Close the affected vertical and horizontal specification audits on the exact installer-continuity candidate; preserve prior audit evidence and reserve readiness for independent R3.

- Complete the affected upstream specification audits for the installer continuity/archive correction; retain prior evidence and advance only to final vertical alignment.

- Reconcile the exact campaign forecast sensor with the single installer archive owner addition; make stored-root conversion, absent-config recovery and incomplete compensation signaling explicit.

- Reconcile installer continuity requirements FR080–082 with SD19/IA25; specify established v3/v4 recovery and existing SQLite archive/restore compensation, preserving primary errors and recoverable material. Correct only the associated scope and verification trace before sign-off.

- Record targeted remaining 0.6.0 audit results: close unaffected local shell/factual checks, isolate installer continuity and database archive rollback custody findings under the existing IA25; retain prior semantic audit evidence.

- Make 0.6.0 campaign revalidation semantic-delta driven: retain unchanged proven audit bodies using one exact current input/evidence binding, reopen only affected obligations and real dependencies, and keep final exact-package R3/Approval gates unchanged.

- Correct 0.6.0 installation history/admission and rollback/commit/finalization specifications after independent REV-01–REV-07 review; retain one installer/readiness owner, require actual-orchestrator proof and distinguish preserved semantic Workbench APIs from rejected physical presentation. No production implementation or sign-off.

- Correct the Order 0.6.0 specification for ALIGN-A09-F02: fresh installer success must observe canonical productive readiness after liveness, before irreversible completion; reconcile P4/P6 and allocate exact installer/setup and bounded server proof without runtime changes or sign-off.

- Reconcile ALIGN-A07-F01: exact Approval package/document identity requires technical and verification correction under existing IA17/29/31; correct FR026/212/222 dispositions and proof bindings without changing T1 scope or sign-off authority.

- Correct the ALIGN-A01-F03 specification: historical destination reach requires exact admitted same-Run conformance, not raw provider completion; allocate the correction and fixture/proof obligations to existing IA17 without expanding T1.

- Correct the G5 Priority-0 dependency contract: prove IA16's exact admitted R3 verdict after IA29 and before IA31; enforce both transitions in permanent fitness without changing T1 scope.

- Finalize the 0.6.0 implementation specification through G5, resolving exact action/producer dependencies, forecast and proof ownership; preserve G5A/R3/sign-off barriers.

- Close 0.6.0 technical design A07–A11/H3, binding current validation and complete result proof to exact Run/Approval lineage; retain 41-path draft scope and require fresh G5/ALIGN/R3.

- Specify exact interrupted governance-proposal recovery and conformed Readiness verdict selection; reconcile the one newly justified existing repository-shell path in the 0.6.0 draft scope and campaign fitness.

- Align the campaign fitness assertion with the canonical closed-by-default document-location disclosure and reject the superseded visibility rule.

- Reconcile linked-remediation admission, document orientation, producing-stage material and durable-decision/current-attention specification across DESIGN A02–A04; rebind exact R1/R2/DESIGN/PLAN identities and proof obligations without extending implementation scope.

- Clarify producing-stage authority material closure and conformance freshness in SD02/IA02; record the remaining linked-remediation eligibility challenge and correct A01's exact audit bindings.

- Close the terminal-origin factual/functional/technical trace, including signed no-op and exact conformed R1 result material, and record the A01 technical audit against the corrected package.

- Reconcile the 0.6.0 terminal route matrix and SD01 reuse with exact Approval provenance; remove stale duplicated modular PLAN package identities and record the failed DESIGN-A01 audit pending exact-package revalidation.

- Clarify exact terminal Approval provenance for both R1 and signed no-op ALREADY_SATISFIED outcomes, and distinguish committed signed artifact membership from working-tree currentness; retain existing outcome-label owners.

- Restore the SD21 foundation-ledger and recurring visual-role ownership constraints lost during forecast reconciliation; retain the architecture sensor unchanged.

- Reconcile the exact 40-path residual/proof forecast, protect 72 excluded owners, compile the modular PLAN candidate and update the protected architecture sensor; preserve all surface/scenario/HUX proof obligations without advancing G4–G6.

- Specify exact current versus historical Approval identity and signed artifact membership, including upstream-return and zero-task retained-history cases, without a new transport representation.

- Reconcile all 112 DESIGN factual classifications with current R2, retain realized owners, and clarify exact PLAN inspection and execution terminal-cause projection.

- Refine SD02's stage-authority declaration as an optional additive policy over mandatory pinned/concern/source/explicit-reference inputs; retain fail-closed required-reference/dependency resolution without blanket v2 manifest migration or self-authorizing root changes.

- Reconcile current F6B component ownership against actual closed APIs/consumers, preserve the accepted foundation, and identify exact remaining technical residuals. Correct SD02's protected project-manifest activation boundary and expose stale PLAN scope/exclusions for subsequent revalidation.

- Specify SD02's exact mandatory-stage, declared-reference and transitive dependency materiality integration at the existing P6 and DESIGN owners; rebind all current R1/R2 pair audits to the corrected factual package. No production mutation, G4 acceptance or sign-off.

- Reconcile C06 durable clarification evidence and define the exact read-only Approval membership integration; retain accepted foundation and classify existing UI residuals without reopening settled behavior. Rebind the non-authoritative reference manifest; SD02 and downstream readiness remain under review.

- Record the current G4 technical revalidation checkpoint, including exact Approval-membership carrier, authority applicability, attention/PLAN/blocker/terminal residuals and accepted-foundation reuse boundaries; keep later gates unpassed.

- Close G3 functional revalidation with current R1 evidence linkage, eleven pair audits and H2; retain existing functional authority and enter G4 technical realization review.

- Close G2 factual revalidation through A11 and H1, preserving the bounded operator foundation acceptance and classified implementation/proof gaps; enter G3 revalidation without production mutation or sign-off.

- Revalidate G2 A04–A10 source facts, including current authority proposal/task/approval admission, exact candidate evidence, guided installation and focus. Retain attention, unreached routing, exact lock/lineage and verification residuals at existing owners.

- Revalidate G2 A02–A03 against the current authority, intake, queue and documentation owners; classify residual applicable-authority closure without duplicating realized changes; correct A01 audit formatting.

- Begin exact-package G2 revalidation; reconcile A01 lifecycle/product facts, superseded label evidence and residual README outcome-language defect without changing product authority or production code.

- Continue IA29–IA34 realization: restore the narrow editor control contract, retain exact proposal inspection across unavailable targets, show sign-off failure on task detail, explain durable-decision input, preserve upstream material access, separate current execution ownership from historical approvals, bind terminal resources to recorded candidate validation lineage, and improve Settings recovery controls.

- Close IA29 Document presentation residuals: render canonical lifecycle maturity separately from edit/Git state, preserve exact historical inspection, disclose upstream Save consequences, and explain active authoring exclusion. Add browser assertions for these interaction contracts.

- Record operator acceptance of the foundational Workbench milestone and exact green verification/IA07–IA08 read-only reuse evidence; retain separate corrected-package readiness and detailed implementation proof obligations.

- Correct the 0.6.0 DESIGN/PLAN execution package for workflow-state and datum/action realization, six evidence-backed consumer dispositions, exact 81-path forecast, full 46-scenario proof allocation and pre-signoff sequencing; rebind derived evidence metadata and reopen package review without changing product behavior.

### Changed

- Admit explicitly operator-designated stacked integration PRs into the existing governed release working branch, using the same exact-candidate verification workflow and required checks as public delivery; keep final master delivery singular.

- Formalize Order's existing P0-P8 functional-pyramid discipline at its canonical governance owner: add proposition-level placement and downward derivation rules, strengthen canonical ownership/explicit flow with semantic-lifecycle closure and noninterference, and open a repository-native conformance WorkItem/register to audit canonical placement and producer-to-consumer meaning without adding Span runtime integration.

- Clarify repository delivery and agent operating rules to batch intermediate implementation commits and trigger remote PR verification at governed milestones while retaining all required checkpoint, acceptance, and exact-candidate release checks.

- Capture separately selected builder and independent-review attempt evidence, retaining the recorded task boundary without attributing reviewer validation results to the builder.

- Apply semantic workflow rail marker colors and symbols to the existing canonical summary projection; stop connectors short of each marker and distinguish reached history from a validation verdict. Make approved-task attempt provenance explicit with aligned full-width subordinate rows and semantic task/Run statuses. Correct the not-started Readiness fixture assertion and inconsistent empty findings copy; retain exact lifecycle behavior.

- Correct Document read/view sizing: governed Markdown content retains its intrinsic height inside the Document content scroll owner instead of collapsing into a zero-basis nested flex viewport. Assert visible, non-clipped Work request preview content on wide and narrow viewports while retaining bounded editor behavior.

- Bind reference lifecycle current/reached history independently from inspection selection for the seeded Workbench fixtures, and assert the exact selected independent-review attempt in recorded validation evidence. Reconcile the reference README authority pointers.

- Preserve Dialogue hook ordering during empty-to-populated Run transitions and separate task-level validation status from selected-attempt evidence; assert both ownership boundaries in certification and browser tests.

- Refine configuration, queue, review, result, evidence and confirmation compositions; preserve the approved lifecycle and action boundaries, improve pending/retry behavior, decision visibility, exact-path confirmation and settled readiness/validation evidence.

- Reconstruct Implementation task/attempt navigation and selected-attempt validation, retain task-level boundary meaning, distinguish loading from absent evidence, and make Approval recovery available when inspecting a task. Tighten governed document and review information grouping.

- Reconstruct the shared conversation and activity canvas: bounded messages, exact question/response context, a full-height activity region, distinct workflow history, and cancellation subordinate to the current interaction. Keep Readiness verdict copy aligned with automatic R3 progression.

- Start the expanded P0.R reconstruction with the compact WorkItem identity composition and restore connected, checkmarked lifecycle visualization with independent current and inspection states. Record the dependency order and restart checkpoint; no intermediate visual acceptance.

- Record the expanded P0.R operator rejection and full-corpus component/interaction audit (UI-07–UI-20) in the existing campaign owner. Correct the lifecycle rail versus subordinate-navigation interpretation; distinguish canonical lifecycle behavior, actual runtime deficiencies and reference/evidence mismatches. No UI implementation or acceptance state is changed by this audit.

- Prioritize and reconstruct the six operator-rejected presentation areas as one integrated P0.R correction: bounded global toolbar, rectangular workflow navigation, explicit message field/Send action, consistent shared radius/boundary roles, selectable task and Settings navigation, and complete Implementation task overview/validation/contract/chronology/resources. Extend the existing targeted reference evidence and regression checks; retain open human acceptance. Record the operator's priority in the campaign owner without changing the reviewed PLAN bytes or excluded atomic adapters.

- Complete the Priority-0 presentation correction with bounded document/editor scroll ownership, direct document inspection and historical-return navigation, container-responsive facts, canonical singleton action treatment, and contextual proposal change blocks with exact source-line checking. Preserve the existing component and workflow contracts.
- Capture static authority-derived reference PNGs at the runtime viewport and theme, rather than embedding independently responsive reference iframes; keep visual disposition distinct from evidence generation.
- Reconstruct Priority-0 Document, Review and productive-stage presentation from current DESIGN/P4: canonical document-first flow without nested editor frames, structured fact groups and consistent task/package resource collections, non-overlapping current/historical navigation, readable narrow editor controls; correct theme-token violations. HUX acceptance remains subject to rendered evidence.
- Re-author the bounded IA27/IA28 toolbar and selected-WorkItem identity presentation from SURF-APP-001 and SURF-WI-001: expose subordinate account identity, restore the single-row title-first hierarchy and test actual account visibility and identity geometry (HUX-05/HUX-10/HUX-11); no downstream phase acceptance is claimed.
- Complete the semantic-owner cutover of Implementation task contracts/master selection, Terminal result composition and Settings facts/sections; keep raw account labels out of ordinary toolbar presentation and require resolved Approval state before screenshot capture.
- Rebuild Review heading/verdict hierarchy, Approval package-document and task information anatomy, canonical divided resource rows and discoverable actions; extend targeted HUX evidence to cover both shared chrome owners and Approval in wide/narrow light/dark states using the declared capture scope.
- Reconstruct the shared Workbench toolbar and identity chrome under bounded IA27/IA28: separate product/Project orientation from compact account/navigation/theme utilities, make the active account label subordinate, restore the title as primary identity, move title edit into the utility group, remove pill styling from ordinary WorkItem kind and duplicate shell dividers, and capture the shared shell in a real Approval destination without claiming Review-body acceptance.
- Reopen the 0.6.0 UI rework after explicit operator rejection of the shared application header, selected-WorkItem identity chrome, mixed radius language and Approval package/task presentation: bind IA27/IA28 and IA31 back to the existing P3/P4/DESIGN semantic owners, add HUX-10/HUX-11, make the theme radius law and ResourceList/ReviewSection anatomy hard acceptance conditions, and forbid current rendered chrome or green evidence generation from becoming a preservation target.
- Revalidate the corrected 0.6.0 R2/DESIGN/PLAN package through fresh pair audits, vertical ALIGN and adversarial R3 after repairing the Workbench proof inputs; the exact package is READY_FOR_SIGNOFF while implementation authorization, HUX acceptance and later IA32-IA34 completion remain separately governed.

- Repair the live 0.6.0 Workbench documentation/reference graph before further UI implementation: remove stale Review/technical-inspection contradictions from canonical P3/P4, close the application toolbar and Implementation master APIs, make Project context and non-generic boundary grammar explicit, replace the 41-file 0.5.0 SVG oracle with a deterministic 37-SURF authority-bound reference atlas/manifest, bind reference fitness to exact P3/P4/theme/DESIGN blobs, and reopen stale campaign/readiness acceptance for fresh revalidation.

- Regovern the 0.6.0 Workbench after the semantic-component audit: make P4 the sole component/API owner, add the missing Section/Facts/ResourceList/ReviewVerdict/ReviewSection/Document/Result composition layer and contextual Proposal change view, regenerate DESIGN/PLAN to a 76-path candidate with one IA-definition owner, and invalidate stale G4-G6/ALIGN/RZ16/sign-off conclusions until fresh revalidation.

- Add the authorized pre-sign-off IA27/IA28 evidence lane before the ordinary browser gate: run the existing five-surface phase-local Playwright capture against the exact candidate, publish it as a separately labeled bounded-evidence artifact, and keep later-phase browser failures visible without mislabeling the bounded artifact as IA26.

- Remove the structural causes of repeated 0.6.0 Workbench regressions: keep permanent P4 free of campaign/migration state, make PLAN reference rather than redefine closed component contracts, invalidate stale G4/G5/G5A/IA27-IA28 grants, compact live campaign control to current state plus current evidence, and strengthen package sensors against stale API/source-string preservation.

- Tighten IA27 foundation execution so structurally divergent resumed UI bytes are removed rather than refactored into compliance: classify every design-bearing foundation owner as conforming, bounded residual or destructive replacement; remove the noncanonical Workbench current-attention primitive and its caller-selected whole-surface status-color selectors; and require fresh P4/SD21/theme authorship plus renewed PLAN/alignment/R3 validation before downstream screen work resumes.

- Correct the governed 0.6.0 Workbench reconstruction package down to the shared foundation: treat the old design-bearing primitive/layout implementation as defect evidence rather than a retained baseline, destructively rebuild the application and selected-WorkItem shell on separate canonical owners with one responsive owner, retain only the audited atomic adapters, phase that foundation/shell cutover before all material-screen replacement, keep Queue/Create/account, document, workflow, review, Implementation, terminal/context and Settings owners non-overlapping, and bind T2-T9 to the exact 37/37 rendered-surface allocation without compatibility with the discarded primitive or screen grammar.

- Implement the authority-driven 0.6.0 candidate across the existing canonical owners: resolve project authority into productive context, govern permanent-authority and durable-decision admission, add current-v2 Change/Defect task non-vacuity and normalized Approval identity without changing published v1 task semantics, converge created/discovered WorkItem registration and queue/create/documentation-Git behavior, align Workbench attention/readiness/Approval/Settings/result semantics and work-kind/theme certification, and require fresh installation to complete productive guided setup while retaining incomplete-v4 recovery, upgrade continuity, and the explicit operator-triggered WorkItem documentation-Git exception.

- Reopen the 0.6.0 design campaign after an adversarial gate audit disproved the former G0-G6 closure: add a separately governed Phase-0 correction for single-owned campaign state, mandatory pair-audit evidence/progression, and exhaustive stable-P3 R2 disposition coverage; strengthen permanent campaign fitness before any new readiness/sign-off attempt.

- Establish WorkItem `work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21` as the sole governed 0.6.0 design-campaign work point: exhaustive concern/requirement inventory, explicit concern START/END investigation boundaries, cross-concern finding tracking, integrated functional-design and technical-design gates, complete P1→P7 traceability, and adversarial readiness before implementation authority.

- Close the documentation-governance failure that allowed 0.5.0 authority drift before any 0.6.0 product redesign: add authority-aware Change/Defect v2 authoring schemas while preserving v1 history, require explicit P3 requirement dispositions, require current-v2 DESIGN and PLAN authoring to carry the complete binding S7 and S8-S10 content contracts, restore functional-core stage conformance output closure so empty/wrong/stale/incomplete lifecycle artifacts cannot promote, strengthen R3 authority-topology review, and bind repository delivery to exact-current-candidate verification without assuming a nonexistent independent reviewer.

### Fixed

- Correct the 0.6.0 Priority-0 proof inputs before visual-fidelity work: make all Document-class reference fixtures document-first with closed subordinate Work request/location context, correct the canonical verification progression to IA29 → IA31 → IA30 → HUX-09 fidelity acceptance, and add permanent architecture/certification guards against either stale proof shape returning.

- Complete the final 0.6.0 Workbench interaction and responsive remediation: keep Retry/Resume recovery actions inside the owning Dialogue state, return proposal review to its owning attempt, remove duplicate Research-document actions, and keep Markdown Save/Cancel fully visible at narrow widths while formatting controls absorb horizontal overflow.

- Reopen IA27/IA28 after bounded rendered evidence proves the application-global header still uses the superseded UX/UI renderer: require destructive re-authorship of the AppShell/Toolbar/header selector realization from current authority, add a read-only 37-surface plus active-state diagnostic corpus before fresh production authorization, invalidate the superseded RZ14 grant, and keep IA29+ blocked until renewed PLAN/alignment closure and exact-package authorization.

- Reopen the bounded IA27/IA28 grant when exact-head browser evidence disproves a no-edit shell assumption: reclassify WorkItem edit-mode action precedence as a bounded residual, correct stale/racy browser verification without weakening later-phase failures, and require fresh G5/G5A plus a new exact-package authorization before production mutation.

- Correct stale 0.6.0 readiness/campaign sequencing after the post-IA26 Workbench authority correction: invalidate the superseded READY_FOR_SIGNOFF package, return current R3 to R2/G3, preserve G3→G5A revalidation before any new realization, and make the sole pre-sign-off exception the exact-package bounded IA27 foundation reconstruction → IA28 first-consumer acceptance tranche that stops before IA29 and feeds fresh R3/G6.

- Complete the 0.6.0 implementation remediation against canonical authority: project only schema/stage-applicable authority into productive context and freshness while retaining the full reachable governance graph for proposal admission, make fresh-workspace verification executable through dependency-lock bootstrap plus pinned Chromium preparation, and permanently certify Order's production OpenCode admission/session/turn boundary against real OpenCode 2.2.6 with isolated `opencode-drive@2.4.1` deterministic simulation.

- Keep the completed 0.6.0 campaign fitness valid after canonical squash delivery: enforce G0 baseline ancestry while the campaign is pre-delivery, then preserve the exact baseline as historical evidence once the campaign package is integrated on `master`, so later release/default-branch verification does not require squashed feature-branch commits to remain ancestors.

- Close the adversarial 0.6.0 Wave 1–4 remediation gaps without adding new semantic owners: preserve one-time required-input focus across Workbench remounts, keep current attention explicit during historical inspection with one direct return to its owning action, and complete permanent proof for durable EVIDENCE input, current-v2 PLAN/R3/sign-off task admission, Approval identity, queue filter composition, documentation-Git blockers, and typed Readiness verdict/currentness separation.

- Make lifecycle Markdown browser verification assert canonical post-save PLAN bytes and editor save completion instead of reconstructing the document from CodeMirror's virtualized rendered lines, eliminating a timing-sensitive false failure without changing product behavior.

- Clarify 0.6.0 documentation-state hygiene so retained G1/PLAN/R3 audit records and the canonical R3 verdict cannot be mistaken for current campaign state, while preserving the campaign registers as the sole current-state owners and creating no parallel plan or readiness authority.

- Restore canonical external-facts snapshot lineage: retain the exact 2026-11-12 factual source under its dated version identity, keep the live factual owner current, bind permanent consumers through stable `GW-DOC-EXTERNAL-FACTS`, and permanently reject dated snapshot/version/Verified-date drift.

- Reopen and close the A06 execution-foundation fidelity gap: derive productive BUILDER/REMEDIATOR edit capability from signed scope rather than `changeSurface` forecast, hard-deny immutable authority/instruction/Git/symlink paths, revalidate exact scope before checkpoint effects, and restore coordinator-owned V6 `CHANGE_BLOAT` with one bounded reduction path.

- Revalidate C12 execution facts on the verified A06 foundation baseline: confirm coordinator-owned in-task checkpoints and forecast-vs-scope validation now conform, dispose C12-F01/F02 as current R1 realization defects, and keep R1-A07/H1 plus downstream design/PLAN freshness explicitly outstanding.

- Implement the separately governed A06 execution foundation: treat `changeSurface` as a reviewed forecast inside signed scope/exclusions, keep signed authority/governance/verification material fail-closed, add BUILDER-only coordinator gate checkpoints with same-Run/same-session continuation while provider execute permission remains denied, and neutrally project checkpoint requests through the existing Workbench Run-event presentation.

- Reconcile and complete the reopened 0.6.0 ALIGN-A06 campaign record: pin the current P6 identity, distinguish current pair-audit progression from historical PASS evidence, repair the PLAN-A02 cross-concern audit proof, define ALIGN finding identities, record the complete F01/F02/F03 ownership/remediation/closure path, and keep downstream pairs blocked until the separately governed execution-foundation prerequisite is integrated and revalidated.

- Require every v2 R2 `REFERENCE`/`DELTA` authority-disposition owner to resolve specifically through canonical P3 authority, reject P2/P4 layer leakage before stage promotion and in permanent WorkItem hygiene, and correct the 0.6.0 campaign ledger without changing its functional or technical design.

## [0.5.0] - 2026-11-17

### Changed

- Reopen and remediate the 0.5.0 Workbench visual closure after strict inspection disproved the former 41/41 MATCH ledger: preserve P1/P2 semantic/control-plane closure, correct current-attention/document conflict semantics, local-vs-application toolbar ownership, Approval decision hierarchy, persistent Implementation task master/detail, focused Settings/account tasks, Queue/readiness hierarchy, and require fresh exact-final-head evidence for all 41 reviewed SVG references before C3-C7 can close again.
- Close the resumed 0.5.0 Workbench conformance through P5 after a renewed completeness audit: finish C3/C4/C5 reference adjudication, preserve stale Approval package documents as read-only historical ArtifactRefs while typed stale authority owns recovery, keep exact current-task execution independent from historical task selection, preserve signed post-signoff authority as read-only material, subordinate technical package/task/Run identity, and permanently certify medium/narrow Implementation and result-first Complete behavior without introducing a second workflow/validation/theme owner.
- Make structural Workbench/Astryx styling recovery a blocking prerequisite for resumed 0.5.0 visual-reference work: classify every mismatch to its canonical owner before editing, restore primitive/foundation bypasses, normalize `theme.css` ownership and public-token use, strengthen permanent CSS/foundation fitness, distinguish screenshot capture from adjudicated visual conformance, and require the full browser-inclusive gate before C3-C6 reference correction resumes.
- Record the audited 0.5.0 implementation state in the governed WorkItem implementation plan: preserve P1/P2 as complete semantic/control-plane foundations, reopen P3-P6 because their visual checkpoints were not validly established, keep P7 incomplete, reject candidate readiness, and require real SPA-to-SVG conformance evidence before any later completion claim.
- Open the 0.5.0 feature-level usability and correctness release with one integrated audit of the released 0.4.0 Workbench UX, OpenCode interaction/execution boundary and lifecycle state model. The release is not a bug-fix train: it must close the product-level usability, interaction and state mismatches through the governed R1 audit/research → R2 functional requirements → DESIGN technical authority → PLAN implementation-plan sequence, with explicit screen contracts for every workflow step, first-class pre-signoff agent interaction, bounded OpenCode activity/error visibility, document-material maturity semantics, complete state-transition/provider-turn validation and end-to-end certification.

### Fixed

- Restore 0.5.0 Workbench presentation ownership before resumed visual-reference correction: return Evidence to `WorkbenchSurface` plus the pinned Astryx `CodeBlock` leaf, remove feature-owned card/component chrome and screenshot-tuned geometry, keep primitive mechanics on public Astryx tokens/canonical Workbench selectors, and add permanent certification preventing feature-to-primitive styling bypasses, raw radius/type regressions and convenience stylesheet/dependency expansion.

## [0.4.0] - 2026-11-16

### Changed

- Recompose the Workbench onto the closed V2 semantic primitive, Astryx theme, workflow-state and browser-observation architecture.
- Replace the accumulated 0.3.0 Workbench design with `GW-DOC-WORKBENCH-UX-V2`, close its functional intra-step/cross-step state-transition model, and add the binding P4/P6 state-machine realization (`GW-TR-082..091`) for pure transition/reach/input derivation, atomic STAGE turn batches, observational reads, command commit rechecks, async browser convergence, current-attention ownership and stable Workbench geometry; further close the workflow semantics into one complete derived language (`GW-FR-232..233`, `GW-TR-097..098`) owned by the existing browser-safe core lifecycle policy: lifecycle transition causes, reach state, STAGE interaction, proposal pending/adoption-in-progress, material currentness, execution owner/validation boundary, operator-facing recovery, observation coherence, current attention and one-way nine-stage rail projection are all finite/exhaustive decisions over existing canonical WorkItem/Run/RunEvent/ArtifactRef/Approval/ExecutionTask facts, with no persisted WorkflowState/rail state/DTO/browser store; close the UI architecture around a complete Workbench primitive/renderer language (`GW-FR-230..231`, `GW-TR-092..096`) and add explicit application-wide component/theme parity requirements (`GW-FR-234..235`) plus the dedicated canonical theme/style owner `GW-DOC-WORKBENCH-THEME-V1` (`GW-TR-099..102`) and pinned-Astryx foundation conformance (`GW-TR-103`), defining exact System/Light/Dark behavior, cross-service primitive visual parity, one root Astryx theme, foundation-first component/layout/accessibility mechanics, public Astryx theme-token reuse before custom CSS, specialist Markdown/CodeMirror/evidence theming, and strict `theme.css`/`styles.css` ownership; the pinned `@astryxdesign/core@0.7.13` audit now binds AppShell/Layout/stack use, command-vs-navigation semantics, field ownership, Dialog/Drawer/AlertDialog selection, table/list density, sparse Badge use, Banner/announcement behavior and deliberate Order-specific non-use of SideNav/Stepper/SegmentedControl for the nine-stage lifecycle rail; the current CSS audit is explicitly non-authoritative and requires removal of hex-named palette variables, raw selector colors, feature-local type/spacing scales, duplicate theme blocks, obsolete breakpoints and bespoke feature component styling rather than preserving them through compatibility aliases; feature/service renderers may supply domain content and approved leaves inside canonical primitives but may not recreate structure, interaction mechanics, workflow semantics or visual/theme semantics directly from Astryx/raw HTML/CSS; reorganize the live Order documentation set by semantic concern (`product`, `requirements`, `governance`, `architecture`, `contracts`, `decisions`, `references`) instead of ordinal filenames, remove obsolete V1/completed-P7/cutover provenance, consolidate still-live rules into their canonical owners, and make documentation fitness validation recursive/path-aware.

### Fixed

- Preserve dirty/conflicted Work request Markdown across canonical source reconciliation and post-save browser convergence, while keeping workflow mutations blocked until the refreshed canonical observation is coherent.

- Carry exact stale Approval/material authority ownership through the canonical typed HTTP failure contract and route recovery to the exact upstream lifecycle owner, keeping source reconciliation separate and eliminating browser inference from error text; preserve `STALE_AUTHORITY` as distinct current attention with a STALE rail marker, and keep reached-but-unsigned Approval history visibly distinct from an actually signed Approval.

- Close the final Workbench P3/P4/P6 coherence gaps before implementation: Task panel is one Dialog-based bounded form surface, Approval remains Review-class at every collection size, Context and Implementation master/detail have deterministic responsive representations, subordinate material selection has one Astryx Selector/adaptive substrate, field-shell ownership and navigation-vs-command semantics are propagated through every renderer contract, the global P4 status and P6 browser-certification text now point only at the current Workbench design, and theme border/activation ownership is exact. Add the governed WorkItem P7 plan at `docs/order/work-items/work_b851ee97-60fa-4082-b332-247b3a75d945/implementation-plan.md`: one cumulative signed execution task (required by the baseline-isolated task model) contains ten ordered implementation units spanning workflow-state policy, daemon read/mutation boundaries, browser convergence, the complete Astryx/theme/primitive migration, every production renderer, legacy CSS deletion and permanent core/daemon/architecture/browser certification, with an exact literal change surface (including the permanent cross-boundary certification owner that must be updated for the expanded primitive set) and the full gate union.

- Restore the omitted 0.2.2 repository-boundary, deferred STAGE-run, and proposal-review fixes in the 0.3 line; the shipped behavior is also recorded under 0.3.0 below.
- Keep failed workflow mutations on their owning activity surface, including human-input, cancel, retry, and resume actions, without losing or duplicating the canonical failure message.

## [0.3.0] - 2026-11-14

### Changed

- Define the Order 0.2.2 corrective functional/P4/P6 design for productive OpenCode workspace containment and model-context admission across every productive agent role, including local-vs-provider failure classification, adversarial certification of ignored dependencies/direct reads/symlink and metadata escape/external references/mutation safety/freshness/restart behavior, a Run-specific `OPENCODE_CONFIG_CONTENT` agent environment, and an explicit trusted-integration boundary for the selected OpenCode Console account, skills and MCP semantics without promoting them into canonical Order authority.
- Redesign the canonical WorkItem information architecture around one lifecycle workflow-step navigation axis: each step owns its dialogue, governed document, proposal review, evidence and current action using the appropriate space class, while the superseded global Documents / Activity / Review / Result destination hierarchy is removed.
- Establish the 0.3.0 WorkItem workflow-centric interaction foundation as a minor feature release: make lifecycle steps the single persistent navigation model, keep Context on-demand, keep task-local actions with their owning material, eliminate navigation reconstruction around proposal/evidence review, and preserve next-stage action continuity after terminal Runs.
- Implement the 0.3.0 workflow-centric Workbench foundation with deterministic step/material presentation policy, one lifecycle navigation model, step-local dialogue/document/review/evidence composition, and permanent presentation/browser/architecture certification.
- Strengthen Markdown editor geometry requirements with final-line long-document scrolling certification and clarify repository Settings around explicit Add repository plus confirmed, non-destructive Disconnect.
- Add the governed Order 0.2.2 P7 implementation plan as one cumulative signed task with exact code/test change surface, trusted Console/skill/MCP admission mechanics, workspace/instruction/failure/freshness implementation steps, and the complete dependency-lock/typecheck/architecture/test/build/browser gate union.
- Add the governed 0.3.0 workflow-centric Workbench foundational P7 plan with explicit per-step implementation ownership, deletion obligations, Research → Requirements progression certification, proposal/evidence return continuity, exhaustive presentation-policy certification, and complete wide/narrow browser coverage.
- Specify the complete workflow-step panel grammar, deterministic primary-material rules, exhaustive Run/OpenCode feedback presentation, mutation pending/success/failure behavior, and the explicit boundary that browser feedback uses canonical Runs/RunEvents rather than invented provider streaming.
- Define complete functional screen contracts for all nine workflow steps and bind each region/material/action to the exact shared Order/Astryx primitive composition used by the corresponding P4 technical design.


### Fixed

- Keep nested Git repositories opaque during candidate capture, preserving valid outer-repository paths and candidate changed-path metadata.
- Keep the research response composer available during proposal review, present bounded wrapped diffs, and return new STAGE Runs before provider turns complete with persisted activity/OpenCode status.
- Enforce the 0.2.2 productive-invocation contract end to end: materialize STAGE from the exact Git-visible baseline/delta instead of the physical tree, prove exact P1 `AGENTS.md` bytes and workspace containment, isolate productive OpenCode configuration, bind the live READY Console account plus exact skill/MCP permissions, classify local admission/freshness failures separately from provider failures, and independently reject repository-instruction mutation.
- Correct the `0.2.1` release history so it describes only work shipped in that version, removes stale `0.2.0` publication residue, and records the complete Settings/account/readiness, repository migration, Source-authoring, workbench and certification scope.

## [0.2.1] - 2026-11-13

### Added

- Add centralized browser Settings with stable native-history destinations for connected repositories and WorkItem document roots, STAGE reference roots, OpenCode accounts, and model/runtime selection.
- Add complete OpenCode account management in Settings, including Add, Switch, Rename and safe Remove flows; final-account removal transitions immediately to account-required readiness while active Runs continue to block account mutation.
- Add browser-first installation completion from a valid incomplete OrderConfig v4 state, with daemon-owned readiness that keeps Settings available for repository, model, account and reference-root recovery.
- Add bounded repository-owned WorkItem document-root migration with exact-byte tree staging, minimal manifest mutation, transactional current-source path updates, rollback, restart/reconcile coverage and lifecycle draft rediscovery.
- Add human-first WorkItem Source authoring that edits only body Markdown while preserving exact portable metadata bytes, complete-file optimistic concurrency and read-only technical source disclosure.
- Add non-mutating workflow-step inspection/navigation across lifecycle documents, Review, Execution and Result, including explicit unreached presentation.
- Add a direct accessible System/Light/Dark appearance switcher while preserving the existing theme preference and persistence owner.

### Changed

- Introduce OrderConfig v4 as the current runtime configuration contract, with nullable model, zero-or-more repositories, deterministic v3→v4 migration, persisted config SHA identity, expected-hash replacement and drift-tolerant stored path reads.
- Replace fail-fast configuration startup with a canonical Settings/readiness daemon owner that supports valid-incomplete v4 boot, READY/ATTENTION repository projection, focused configuration mutations and serialized immutable runtime activation/rollback.
- Move full OpenCode account management out of the application shell; the shell account control now exposes only concise current-account/attention state and navigation to Settings.
- Consolidate WorkItem identity, workflow progression, workspace modes and contextual actions into one compact top rail, and fold document Git state plus Markdown editing controls into a coherent editor/document control surface.
- Establish and close the governed 0.2.1 functional, technical and implementation-plan baseline for centralized Settings, installation continuity/readiness, repository/document migration, human-first Source authoring and compact workbench interaction.

### Fixed

- Wait for the pinned OpenCode account integration to finish registering before querying saved accounts, preventing clean installation from surfacing a transient upstream 404 as an internal daemon error.

### Internal

- Add permanent cross-boundary architecture and installed-state certification for configuration/runtime ownership, repository recovery and migration, OpenCode account readiness/removal, Source metadata fidelity, workbench navigation/chrome, direct appearance control and obsolete-path absence.
- Strengthen final ownership sensors so canonical config writing remains singular, CoordinatorRuntime configuration remains immutable, browser configuration/metadata shadow owners remain absent, and ordinary Source authoring stays on the body-only command path.

## [0.2.0] - 2026-11-13

### Added

- Added permanent public-repository PR verification, governed release publication, package-derived runtime versioning, and reproducible release bundle/checksum tooling for the 0.2.0 release train.

### Changed

- Define the Order software-factory product identity, aperture-based brand assets, and public README messaging around ideas becoming verified results.
- Add structured GitHub issue intake for bug reports, feature requests, and private security reporting.
- Add adversarial cross-boundary certification for repository-native Git admission, three-account OpenCode identity switching, and canonical UI/runtime ownership.
- Add a responsive global OpenCode saved-account utility for safe switching, rename, external device sign-in, auth attention, and active-Run mutation blocking.
- Integrate repository-native documentation Git state/save, direct title management, archive/restore, archived queue visibility, and project-local creation paths into the existing CodeMirror workbench.
- Add installation-global saved OpenCode account discovery, activation, rename, and retained device-login control behind the authenticated daemon API without exposing credential secrets.
- Replace active-only Dialogue with an all-Run Activity workspace and human workflow orientation across the WorkItem surface.
- Persist bounded, secret-safe provider turn diagnostics as canonical Run evidence with failure linkage.
- Add the canonical typed HTTP failure boundary with actionable source/current-state diagnostics.
- Add canonical WorkItem documentation Git status and exact path-scoped commit persistence.
- Add canonical WorkItem title editing and repository-native archive/restore projection semantics.
- Cut productive WorkItem configuration, source discovery, lifecycle drafts, and persistence to repository-native v3 semantics with bounded v2 migration.
- Formalized public-repository delivery through pull requests, semantic release impact, changelog entries, versioned release PRs, immutable tags, GitHub Releases and certified release artifacts.
- Extended the implementation-ready repository-native workbench plan to include permanent CI/release automation and a target `0.2.0` public release.
- Reorder the public README around product value, lifecycle, result semantics, installation, operating context, and repository documentation; remove contradictory pre-release/release installation copy.

### Fixed

- Finalize publication recovery for the first public release from the certified replacement `0.2.0` candidate.
- Ensure repository-triggered exact release retries execute the full publication path even when the certified replacement candidate keeps the same package version as its parent.
- Replace the incorrect Order logo construction with the approved six-blade aperture mark across every repository brand asset.
- Correct the horizontal Order logo canvas crop so the visible mark and wordmark render centered in the GitHub README and other fixed-width placements.
- Force GitHub to render the corrected centered README logo plate from a new asset path instead of a stale cached SVG.
- Make the first certified `0.2.0` release archive directly installable without Git metadata while preserving exact release commit/version provenance and the packaged production build.
- Corrected the canonical public-release governance document path so it participates in active documentation ownership checks.
- Make release publication race-safe by validating the immutable release commit remains reachable from `master` instead of requiring it to remain the moving branch tip, preserving exact retries after later merges.
- Add a governed PR-triggered exact release retry request so failed publication can be resumed through the same release workflow when workflow dispatch is unavailable.
- Permit a failed unpublished release candidate to be replaced at the same version only while its tag is absent and the replacement re-freezes current unreleased changes through the normal release PR gates.
