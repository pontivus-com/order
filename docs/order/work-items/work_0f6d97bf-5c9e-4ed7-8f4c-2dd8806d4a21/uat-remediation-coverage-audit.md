# Order 0.6.0 — Productive workflow coverage audit and regression obligations

**Status:** dedicated UAT factual investigation and verification evidence; not an execution or acceptance verdict.
**Baseline:** release/v0.6.0, `7c686470756d35a52ea5f13ffaeaef872f63b231` (retained green PR #91 CI 46220469994).
**Control:** [governing remediation plan](uat-remediation-specification.md). Operator-directed expedited UAT remediation is governed by this dedicated package, not the ordinary native WorkItem/campaign path. The original signed artifacts remain historical and unchanged. Resolve material remediation decisions in the dedicated requirements/design before dependent implementation; T11 integrates the verified delta into the permanent canonical functional and technical design owners after remediation.

This is factual baseline evidence plus the required investigation/closure matrix. It does not claim all later workflows are broken or declare any gate closed. Baseline source was inspected on the PR #92 tree, unchanged from 7c686470 for production/test files. Actual local installation, exact-provider scenarios and remaining route-by-route inventory have not been executed in this documentation change.

## 1. Findings and evidence

| Finding | Observed defect / disposition | Baseline evidence |
|---|---|---|
| UAT-01 | Settings-to-Project/Work queue navigation is not discoverable; operator requires actionable ancestor breadcrumbs. Existing conditional Work queue link is not sufficient. | ui/src/app.tsx:386–425; primitives/WorkbenchToolbar.tsx; theme.css:78–187. |
| UAT-02 | Operator rejects header as a whole: typography, alignment, hierarchy, spacing and theme/component composition. | Existing toolbar mixes custom flex/markup/Link chrome and Astryx leaves, with horizontally overflowing utility group. Earlier keyboard pass does not establish visual fitness. |
| UAT-03 | Primary proposal review omits actual red/green additions/removals; exact diff is hidden behind a disclosure. | ui/src/DocumentChangeView.tsx discards deleted text into removedBefore/removedLines, groups neutral Changed blocks; theme.css:1422–1460. tests/browser.spec.ts:7881ff checks region visibility and collapsed exact patch, not deletion content. |
| UAT-04 | Start Research fails: stage template AuthorityRef is not reachable in R1 context: GW-DOC-WORK-LIFECYCLE-V1. | src/core/work-item-source.ts:149–218 requires pinned refs; src/daemon/authority.ts:577–596 checks resolved refs; src/shell/project.ts:189ff bootstrap omits refs; src/daemon/settings.ts:150ff accepts structurally valid manifest as READY. Failure precedes provider admission. |
| UAT-05 | Documentation Git save requires repository-local user.name/user.email; installation does not actively establish attribution. | src/shell/repository.ts:769–774, 935–952; ui/src/DocumentWorkspace.tsx blocker copy. Guard itself conforms to existing authority; missing guided setup/recovery is the gap. |

Exact local target manifest, Git config and rendered viewport were not inspected; local circumstances remain to be collected. Do not attribute UAT-04 to OpenAI/OpenCode/model failure. No evidence yet establishes later workflow failures.

### Certification root cause

- tests/daemon.test.ts:318–388 maps many Order refs to a generic AGENTS.md and preconfigures Git identity; suitable mechanical fixtures, not onboarding proof.
- tests/installer.test.ts:52–76,339–378 installs a fixture with no framework refs and an already configured Git author; verifies configuration/login/serve, not actual Research.
- tests/e2e-server.ts:475ff and 907ff supplies synthetic authority and seeded lifecycle/conformance; tests/browser.spec.ts:7190ff intercepts Start Research and returns a fixture Run. Valid presentation evidence, not productive command proof.
- tests/opencode.test.ts:654–849 exercises real OpenCode 2.2.6 with Drive 2.4.1 directly via admitProductiveOpenCode/runOpenCodeTurn, proving one STAGE turn, not complete installed workflow.
- .github/workflows/ci.yml provisions exact simulation tooling; the gap is coverage/composition, not missing infrastructure. GW-FR-103-OPENCODE-INTEGRATION-CERTIFICATION-COVERAGE and GW-DOC-OPENCODE-INTEGRATION-V1 §14.4.4 already require representative productive-role proof.

## A. Additional confirmed certification defects

| ID | Exact source evidence | Consequence / required correction |
|---|---|---|
| TG-01 | tests/installer.test.ts:52–76,339–378: no mandatory refs, preconfigured author, checks login and serve then returns success | Reproduce through real fresh setup then actual WorkItem/Research. No preloaded framework aliases or identity in missing-setup scenario. |
| TG-02 | tests/daemon.test.ts:318–388: all mandatory framework references mapped to generic AGENTS.md | Structural/mechanical proof only. Representative adopter fixture must contain genuine framework and project-owned authorities separately. |
| TG-03 | tests/e2e-server.ts:475–511,907–1000 and 2528–2607: seedConformance and fixture /start-stage insert RUNNING/STAGE_STARTED, update IDEA→R1, providerSessionId null; /submit-input directly appends event/updates state | Real command integration bypassed. Preserve visual fixture; new tier uses real production HTTP/daemon, actual provider session, no fixtureControl. |
| TG-04 | tests/browser.spec.ts:7190–7373: /start-stage, /submit-input, retry /start-stage and execution /tick via fixtureMutation and intercepted success responses; cancel/resume use actual routes on seeded state | Positive browser start/input/retry/execution evidence does not cover real admission/effect chain. Test actual transitions incl. cancel/resume on real runs. |
| TG-05 | tests/e2e-server.ts:1706–1764 seedNativeCandidate: real package/signOff and Git patch capture, but directly stores Builder/Reviewer Runs, validation/candidate events, task state and OPENED review; browser native Acceptance tests start from this seed | Valid exact candidate/readback/UI evidence, not proof of Builder/Reviewer/Remediator production lineage. Generate candidate via actual execution and review; exercise final QA correction and acceptance on actual lineage. |
| TG-06 | tests/daemon.test.ts:6948–7107 uses createFakeOpenCode("fix") and seedSignoffScript; real coordinator V0–V7/QA/report/retest assertions | Strong narrower orchestration evidence; not exact provider integration nor onboarding-to-signoff proof. Carry existing tests forward; add actual pinned process counterpart using authentic stage-produced package. |
| TG-07 | tests/opencode.test.ts:654–849 directly invokes admitProductiveOpenCode/runOpenCodeTurn on a README workspace; tests/opencode-drive-controller.ts returns one constant AGENT_MESSAGE_FINAL and attaches no tools | Real pinned process/transport proof for one STAGE turn only. Extend scenario model exchange, actual tools, roles and workflow caller; verify real model requests and no fabricated result. |
| TG-08 | .github/workflows/ci.yml:22–24,71–89 provisions Drive; .github/workflows/release.yml:25–29,89–96,133–143 provisions only OpenCode; tests/opencode.test.ts:617–630 skips Drive if env absent unless REQUIRE=1 | **Confirmed release verification omission**: exact-pin Drive test can skip on actual release/retry path. Provision and require same exact integrated tier for PR and release/retry. Negative CI guard proves missing dependency/required cases cannot produce green. |
| TG-09 | pontivus-order.toml:342–360 test/browser inheritEnv lists test state root, OpenCode binary/model, not DRIVE_ROOT or REQUIRE_OPENCODE_DRIVE | Governed logical verification cannot be credited with Drive execution from PR environment alone. Inspect actual gate env/preflight and fix allowlist/provisioning/mandatory execution under upstream authority before dependent sign-off. No self-edit of signed verification. |
| TG-10 | tests/browser.spec.ts:7881–7899 tests visible generic document-change-region and hidden pre; DocumentChangeView.tsx:43–49,65,85–89 discards deletion/newline detail and ignores new hunk start; ProposalReview disables Adopt only on base/fetch/pending, not reconstruction result | Test asserts container instead of semantic content and primary consent eligibility. Exact addition/removal and invalid reconstruction tests required; verify independent server admission remains. |
| TG-11 | tests/browser.spec.ts:1462ff VR-02 checks keyboard reachability with existing conditional toolbar navigation, not full label/essential link visibility or header visual fidelity; prior visual disposition superseded by UAT | Exact header visual and usability proof incl. breadcrumbs, responsive no essential clipping, long labels, canonical theme and actual navigation. |
| TG-12 | tests/browser.spec.ts:1955ff intercepts readiness/account responses; 6250ff/6308ff inject Git status/commit conflicts; installer identity prefilled | Valid recovery UI/state proof; not real setup/readiness/identity write and readback. Add real recovery effect with config loss, preserve unrelated repository state. |

## B. Workflow-wide audit matrix (initial coverage map; complete under T04)

Evidence classifications: ACTUAL = production path actually traversed for the cited proposition; ISOLATED = narrower shell/core/daemon effect or fake provider; PRESENTATION = seeded/mocked UI observation; GAP = no adequate proof established in this review. Do not infer missing proof means functional defect. The implementation team must expand each family into actual P6 §18/§38 route/action and automatic transition rows and cite exact test/run assertions.

| Boundary / action family | Existing proof and limitation | Mandatory actual-boundary evidence / remediation task |
|---|---|---|
| Distribution / install / update / service recovery | Installer tests exercise actual transaction with controlled external effects; fresh setup identity prefilled. Packager includes tracked docs, not test fixtures. | Clean checkout and packaged installation with exact marker/assets; valid/incomplete/absent manifest, author missing, upgrade retained choices, partial/cancel/rollback, real daemon readiness. T04–07/T08. |
| Settings repository add/remove, authority/root repair, account add/select/rename/remove, model change | daemon tests 1680ff,1846ff,2154ff exercise runtime replacement/HTTP; browser 1714ff/1955ff uses intercepted account/readiness; exact-pin account test empty set + simulated account binding. | Actual repository/config read-write-readback and active Run mutation rejection; real pinned account/model binding under controlled simulation, recovery and exact runtime activation; no remote OAuth claim. T04/T06/T07/T08. |
| WorkItem intake, schema catalog, create/discovery, source diagnostics/reconcile, direct Markdown Save | browser fixtures create configured project and seed material; daemon 4492ff,5068ff exercise source conflict. | Real newly installed adopter, all authoring kinds and current/retained pins, source bytes and readback, stale edit and source drift, direct Save versus Git commit, rejection/no effect, restart rediscovery. T05–08. |
| IDEA→R1 and R1 progression | missing ref guard test daemon 6102ff intentionally negative; browser 7190ff fixture start; Drive direct STAGE only. | Actual WorkItem creation, start, persisted canonical context, real provider session and input/proposal/output, conformance and correct outcome; Investigation/Audit terminal variants. T04/T05/T08. |
| R2/DESIGN/PLAN/R3 stage progression | e2e seedConformance, fake daemon stages; daemon 3609ff/3757ff invalid output checks. | Actual stage-specific prompts/pin closure, R2 owner dispositions incl. framework-only rejection, valid task grammar, each stage-produced artifact and mechanical/semantic conformance; negative missing/stale/invalid/return-to-owning-stage. T05/T08. |
| STAGE turn admission, continuation, required input, retry, cancel, proposal adopt/reject | fixture /submit-input and /start-stage, browser 7190ff; daemon 4892ff/4982ff/7760ff/7877ff/7971ff/8063ff/8211ff useful real coordinator with simulated executable. | Real pinned sessions, exact prompt ID and trigger, actual continuation, human input vs cancel race, duplicate/lost response, actual adoption then re-resolution, reject no bytes changed, invalid output repair, session drift and restart; actual no-effect assertions. T04/T08. |
| Documentation Git save / proposal review / readiness of package | browser Git conflict/mock assertions, real narrower shell/daemon; primary diff lacks deletion content. | Actual local identity setup/recovery, exact consent branch/HEAD/path hashes, unrelated staged preservation, conflict without rebind, exact visible diff and invalid reconstruction guard; signed package reads real committed source. T03/T06/T08. |
| Approval / exact package / sign-off / historical criterion | daemon 941ff/978ff exact closure observations; browser 7804ff mocked prospective package; 8050ff signoff route interception (inspect actual callback before classifying); seedNativeCandidate calls actual signoff but on seeded stages. | Real R3-produced closure, exact committed baseline, explicit signoff; stale/missing material, wrong hash, historical signed manifest and criterion, no implicit approval. T05/T08. |
| Implementation scheduling / task eligibility / checkpoint | browser 7009ff/7190ff fixture tick; daemon 6948ff/7108ff actual coordinator fake provider. | Actual execution start/tick/automatic eligibility; fresh isolated workspace, actual OpenCode builder edits, signed gate request/result continuation, dependency semantics, deny scope and immutable instruction edits, no unauthorized effects. T04/T08. |
| V0–V7 validation / independent Reviewer / no-change | fake daemon execution has strong V0–V7 ordering/evidence; seeded browser candidate. | Actual validation commands against actual candidate, real read-only reviewer session, no-op independently evidenced, scope/architecture and minimum-change evidence, exact final gates, failure and report classification. T08/T09. |
| Remediation / cancel / recovery / stale authority | daemon 7426ff bounded second failure, 7555ff cancel/resume, 8681ff staleness; fake provider. | Real remediator edit/permissions and bounded retry, repeated failure blocks, cancel/resume, source/authority drift return before candidate proof, process loss correct origin, actual recovery after restart. T08/T09. |
| Acceptance / findings / correction / retest / terminal | daemon 6948ff real coordinator fake provider, seedNativeCandidate presentation fixtures and browser native QA. | Real candidate from actual pinned execution; exact membership, test-copy isolation, report/submit independent assessments, actual correction returns new candidate hash, retest/disposition/accept, unresolved/stale/foreign/double decisions reject; historical and terminal readback. T08/T09. |
| Terminal Investigation/Audit, archive/restore, linked remediation and delivery | browser seeded terminal results 8324ff; some create/terminal commands real. | Actual non-delivery completion and proper outcomes, linked WorkItem from admitted origin only, archive/restore/preservation/readback and no implicit delivery; release/installation remains explicit. T08/T10. |
| Observation/fault paths / technical evidence | seeded/rendered phase and diagnostic completeness prove UI presentation; numerous route injected errors and synthetic history. | Real events/artifacts/diagnostics and evidence readback at each affected lifecycle state; hash/ownership/stale/corrupt/foreign access guards; actual failure recovery plus visual evidence. T08/T09. |
| PR / signed logical gate / release retry | TG-08/TG-09 confirmed gaps. | Same exact mandatory integrated scenario set, pinned dependency provenance, failure on absent prerequisites or skip, exact candidate/tree, actual test enumeration/role proofs. T04/T08/T10. |

## C. Evidence and verification boundary

The coverage inventory records actual source/isolated observations and evidence gaps, not universal workflow defects or a passing integrated suite. SD-07D/F.3 own required proof semantics; PLAN T04/T08–T11 and §§4.4/7 own execution and completion. Preserve actual source identity, caller, asserted effect, failure origin and evidence limits. Current unresolved outcomes are in V/W/X.

## E. Investigation batch 2026-11-29 — exact source findings (INV-01/02/05/08)

Reviewed PR #92 head `4147e90116a29b412c20005dcfce7ae4a6321e3c`, production baseline `7c686470756d35a52ea5f13ffaeaef872f63b231`. The following are static evidence, not executed integration results or a full audit. See governing plan §9 for investigation and admission boundaries.

### E1. Direct template authority inventory

Source extraction from src/core/work-item-source.ts:31–38,96–358 and exact root manifest [refs] produced eight schema IDs (four current v2, four retained v1) and fourteen distinct literal GW-DOC/GW-FR references across intake/stage definitions. This is the direct seed inventory only; runtime-declared refs, P1 defaults, concerns, explicit dependencies, signed refs and other sources still require closure. Paths below are exact baseline mappings, not the proposed adopter authority map.

| Direct reference identity | Baseline path | Initial applicability question |
|---|---|---|
| GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V1 | docs/requirements/work-item-documents.v1.md | Retained authoring framework; historical product detail must not become adopter P3 |
| GW-DOC-WORK-ITEM-DOCUMENT-SYSTEM-V2 | docs/requirements/work-item-documents.md | Current authoring framework; same concern boundary |
| GW-DOC-WORK-LIFECYCLE-V1 | docs/requirements/work-lifecycle.md | Lifecycle framework and Order product requirements; classify atomic concerns |
| GW-DOC-LIFECYCLE-CONTEXT-V1 | docs/requirements/lifecycle-context.v1.md | Retained framework context semantics |
| GW-DOC-LIFECYCLE-CONTEXT-V2 | docs/requirements/lifecycle-context.md | Current framework context semantics |
| GW-DOC-SPECIFICATION-STANDARD-V1 | docs/requirements/specification-standard.v1.md | Retained specification framework |
| GW-DOC-SPECIFICATION-STANDARD-V2 | docs/requirements/specification-standard.md | Current specification framework |
| GW-DOC-TECHNICAL-ARCHITECTURE-V1 | docs/architecture/technical-architecture.v1.md | Retained Order-specific technical architecture mixed with workflow constraints |
| GW-DOC-TECHNICAL-ARCHITECTURE-V2 | docs/architecture/technical-architecture.md | Current Order-specific technical architecture mixed with workflow constraints |
| GW-DOC-CANONICAL-CONTRACTS-V1 | docs/contracts/canonical-contracts.v1.md | Retained Order-specific runtime contract mixed with framework requirements |
| GW-DOC-CANONICAL-CONTRACTS-V2 | docs/contracts/canonical-contracts.md | Current Order-specific runtime contract mixed with framework requirements |
| GW-DOC-VALIDATION-STANDARD-V1 | docs/requirements/validation-standard.md | Validation framework and Order realization requirements; classify atomic concerns |
| GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION | docs/requirements/work-item-documents.md | Exact concern within shared document |
| GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW | docs/requirements/specification-standard.md | Exact concern within shared document |

All fourteen map in Order's own manifest. That does not establish authentic independent Order-owned resolution, correct semantic classification or transitive completeness. The root manifest places technical-architecture in P4 and canonical-contracts in P6; these are Order product authorities when self-hosted. GW-DOC-PROJECT-GOVERNANCE-INTEGRATION §§1–3 explicitly separates framework kernel/defaults and project-specific content. Mandatory template pin validation (work-item-source.ts:590–605) forbids simply omitting required references. A concern-level classification and versioned template decision are necessary, not just successful lookup.

### E2. Authority protection and applicability traces

| Producer / consumer | Verified source behavior | Design consequence |
|---|---|---|
| core/governance.ts:97–164,166–267 | One transient ResolvedProjectAuthority; ref tuples, selected layers, precedence, defaults/overrides/extensions and fitness; exact ref closure | Extend this owner; no second executable registry |
| daemon/authority.ts:650–726 | v2 applicable refs derive from template, stage refs, explicit upstream/output, overrides/extensions, inherited defaults and concern paths; ref closure then ordered path/layer projection | Origin alone cannot distinguish multiple concerns in same artifact; preserve historical v1 behavior |
| daemon/stage.ts:390–412 | R2 disposition owner checks P3 manifest pattern membership | Framework-only ref must not qualify as adopter P3 owner |
| core/governance.ts:349–380; daemon/stage.ts:600–655,1240–1275,1330–1370 | Shared permanentAuthorityProposalIsAdmitted checks role, layer and selected target path; called at turn admission, adoption and post-application recheck | Shared policy must reject managed framework mutation even when path belongs to permitted layer |
| daemon/execution.ts:475–480,560–598,882–895; daemon/validation.ts:160–184 | Execution protection collects plan/R3/material closure paths and applies scope checks at checkpoint and final validation | Investigate nonmaterial managed snapshots: protection must not depend solely on whether this Approval references a framework file |
| daemon/authority.ts:240–264,1582ff | Signed criterion and historical closure resolve exact committed material | Preserve historical exact bytes and source identity |
| daemon/work-item-documentation.ts:35–72 | Documentation recording restricts scope to source/lifecycle artifacts and archive marker | Separate explicit setup recording; do not widen WorkItem documentation commit |

These are proven source predicates and foreseeable design gaps, not reproduced exploits. Further trace actual direct authoring, permission projection, signed scope and upgrade path; derive shared classification before code.

### E3. Historical authorization and integration verification evidence

Campaign plan exact blob `b2378c38cc3f08ef5cb0b63b40f6a8dcdbe049eb`, §§7/18, root implementation-plan order-tasks block and tests/architecture.test.ts:114–310 were read. Existing exact T1 scope has 62 paths and does not authorize the remediation proposal files; protected manifest explicitly excluded. PR #83 and PR #91 are both open and unmerged at observation; PR #92 is not a historical post-squash work context. The sensor freezes exact reviewed inputs; adding out-of-scope tracked inputs under active T1 or modifying frozen control cannot be treated as legal continuation. This remains a concrete integration/verification compatibility finding, not an entry condition for the dedicated remediation. The operator subsequently directed the expedited path in governing plan §9.1; do not execute under T1, reopen the prior campaign or weaken fitness. Resolve actual candidate integration compatibility at INV-08/T10/T11 with required sensor proof; no control-state changes or sensor execution performed here.

The manifest [verification.test]/[verification.browser] lacks both Drive env names. Release retry checks out requested target (release.yml:37–63), then runs that tree's tests (133ff); if the selected target lacks the mandatory scenario contract, green test status is insufficient. INV-05 must establish admitted target eligibility and fail-closed required-case identity proof. Exact existing Drive controller and canonical external facts establish deterministic model simulation, not all multi-turn/tool/trusted-integration behavior. INV-04 experiments remain required.

### E4. Baseline observations and operator design disposition

At this investigation the operator approved SD-01's compact single-row header. Baseline ui/src/app.tsx:240–289,390–429 supplied Project onChange only without a selected WorkItem; WorkbenchToolbar rendered static Project context otherwise. The older P3/P4 composition was the defect baseline, not a preservation target. UAT-04 fails upstream of OpenCode; TG-01–09/12 identify evidence gaps in the productive chain, not proof that every downstream command fails. Exact earlier source and disposition: [review E4–E5](https://github.com/pontivus-com/order/blob/2c070d65d3f6b7fa504e91652b6db51b4c5fad7e/docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-coverage-audit.md#L128-L137). SD-01 and SD-03F/G/H/H.1 own current decisions; §S and §X record executed observations.

## F. Integrated productive-path source investigation and focused patch experiments (2026-11-29)

Exact inspected remediation head `b9c1afcc7725ae9c71ac538a610bab2358bca838`; production baseline remains `7c686470756d35a52ea5f13ffaeaef872f63b231`. The following source facts refine INV-01/02/03/04/07; they are not a claim of full installed-product or exact-pin Drive execution.

### F1. Confirmed causal chain and existing proof discontinuity

| Boundary / exact source | Observation and consequence |
|---|---|
| src/shell/project.ts:112–179,189–208,322–386 | Manifest resolution validates supplied refs/rules/gates, not the mandatory schema pin closure. Bootstrap has P1 AGENTS.md when present, empty P2–P6 and no refs. Structural validity is legitimate for discovery; it is not proof of productive stage admission. |
| src/daemon/settings.ts:101–213,279–351; src/shell/setup.ts:718–768 | repositoryState derives READY from validated manifest snapshot; installationReadiness uses that status and provider/account/model checks. Fresh installer trusts the authenticated readiness response. Established installer reports readiness without rolling back. Neither proves mandatory template authority or local Git attribution. Correct the shared observation, not install success copy. |
| src/daemon/settings.ts:543–570 | Settings Add requires an already-valid manifest; unlike installer prepareProjectRootForInstall it does not create a missing one. Do not implement separate setup paths or widen unconsented repository writes. |
| src/daemon/server.ts:977–984; src/daemon/stage.ts:941–1012; src/daemon/authority.ts:554–595,987–1084 | Actual POST /api/work-items/:id/runs checks account stability/readiness, then resolves exact stage context before Run insertion, IDEA→R1 transition and scheduling. Missing template ref throws upstream of productive provider invocation. This is a pre-admission failure, not a persisted provider turn failure. Preserve no Run / no transition on this rejection; assert at real ingress, not just helper invocation. |
| src/daemon/authority.ts:671–700; src/core/governance.ts:235–267 | Resolver derives inherited default IDs regardless of source reachability; applicableAuthorityPaths adds a default ref only if it is already reachable. Thus absent inherited-default source can be silently omitted from the material set instead of diagnosed. Distinguish genuinely overridden defaults from missing Order-owned default material. Confirm exact default semantics against canonical rules; do not interpret successful lookup as complete context. |
| tests/shell.test.ts:294–327 | Explicitly asserts generated manifest has refs={} and empty concerns/verification. Valid narrow bootstrap proof, not productive readiness. |
| tests/installer.test.ts:339–377 | Fake OpenCode, setup function, config/prompt output and login/serve checks; no WorkItem/Research. Valid guided-choice evidence, not installed full path. |
| tests/daemon.test.ts:5933–6020 | R1 pin mapping checked with fabricated stub documents and other fixture aliases; resolves context helper only. Valid identity-selection proof, not semantic ownership or productive admission. |
| tests/daemon.test.ts:6102–6164 | Explicitly expects missing pin error and zero Runs after direct resolveStageContextState call. Confirms intentional guard; does not test HTTP, installed readiness, real provider invocation or automatic correction. |
| tests/opencode.test.ts:618–654,774–848 | Exact pinned provider test calls production shell admission/turn and checks version, compatibility marker, session model, permissions and fixed event. Does not start through daemon stage command or prove persistence/conformance. |
| tests/opencode-drive-controller.ts:19–55; tests/fixtures/opencode-drive-wrapper.sh | Constant response, attachTools([]), fixed backend ws://127.0.0.1:40950, compatibility marker; wrapper adds simulation model and special-cases account-control. No request/session/step assertion or per-scenario result ledger, no real role/tool behavior proved. Determine pinned request/tool/transport semantics and isolation of concurrent Runs before extending; marker alone is not case proof. |

Conclusion: the UAT failure is a compositional test escape. The bootstrap, readiness, negative authority helper and positive provider tests prove separate propositions that do not jointly establish successful productive Research. The first integrated regression starts with the actual installer or supported repository onboarding of a representative clean adopter with no fabricated Order refs and missing local identity, observes real readiness, invokes actual /runs, and verifies true provider request/session, stage events and durable state. A missing genuine project authority must still block where applicable. Do not change the provider to hide the earlier context failure.

### F2. Authority carrier feasibility — single-baseline constraint is real, not a resolver-only assumption

| Consumer | Verified source law |
|---|---|
| src/core/contracts.ts:677–705,1365–1410 | ArtifactRef has repositoryPath, role/layer, hash, nullable gitCommit but no source origin; Approval has one baselineCommit. ProjectManifest refs/dependencies are project-relative. |
| src/core/canonical.ts:123–184; src/core/governance.ts:526–553 | Material identity/freshness/dedup uses path/role/layer/hash; package hash binds those projections and one baseline. Same path in two source roots is not distinguished. |
| src/daemon/authority.ts:465–516,987–1084 | Material read and stored snapshot always use WorkItem repository. |
| src/daemon/authority.ts:1222–1313,1582–1647,1650–1793 | Signed closure explicitly requires every artifact gitCommit === Approval.baselineCommit; rematerialization and sign-off read each path from target commit and verify current working bytes. Task refs resolve from project manifest. |
| src/daemon/authority.ts:240–264; src/daemon/coordinator.ts:623–645; src/daemon/run.ts:170–195 | Historical criterion, exact artifact inspection and prompt rendering all read target-repository path/commit; signed ref lookup reads the signed target manifest. |
| src/shell/sqlite.ts:75–86,895,1446–1479 | Persisted identity and lookup use existing seven ArtifactRef fields. A new source origin cannot be reconstructed from current installed location. |
| src/installer.ts:1083–1130,1393–1404 | Upgrade replaces active installation directory and retires old application backup after commit. Current installation marker is not a retained historical authority archive. |
| GW-DOC-LIFECYCLE-CONTEXT §4; GW-DOC-CANONICAL-CONTRACTS §§6/7/38; GW-DOC-TECHNICAL-ARCHITECTURE §§8/12 | Exact project manifest, committed single-baseline material and signed historical resolution are intentional existing requirements, not incidental path reads. |

Carrier comparison: a direct lookup of installed documents would solve reachability only. It would fail sign-off and historical inspection unless the source-aware identity, package encoding/versioning, SQLite/persistence, resolver/manifest, prompt and observation consumers and historical-byte custody were coherently changed. An implicit fallback, absolute path, current SOURCE_COMMIT or unbound prompt injection is rejected. A new broad multi-source Approval model is not justified merely by this UAT failure. At this observation the repository-contained option was considered because the existing contract was single-baseline. The later H2 source comparison established the bounded source-aware alternative; SD-03F/G/H/H.1 admits it, not repository copying. The original comparison remains historical evidence.

### F3. Readiness boundary and Git attribution

repositoryState currently loses identity fields on any validation error and readyRepositoryRoots is reused by configuration activation/source reconciliation (settings.ts:459–540) and execution scheduler (352–373). Therefore indiscriminately marking an otherwise readable project ATTENTION and reusing the same filtered roots for discovery/recovery can hide existing WorkItems and unrelated operations. Keep structural connection/identity and per-command prerequisites distinct. Reuse the existing canonical observations, not a second persistent state or separate UI policy. Fresh setup must validate mandatory readiness; established update retains its recovery behavior. Git local identity read is private repositoryLocalIdentity (repository.ts:769–775); documentationGitStatus already uses MISSING_GIT_IDENTITY and commitDocumentationPaths rechecks local identity/branch/HEAD/Git operations/expected paths then explicitly supplies author/committer environment (repository.ts:915–1014). Reuse it; no relaxation of commit guard, no widening of document commit. Exact effect-sequence proposal is in SD-04B/05A.

### F4. Exact patch contract: source facts and isolated executable evidence

src/daemon/stage.ts:1190–1210 returns empty bytes for baseSha256=null without checking whether the target appeared; existing-file base read validates exact hash. The browser decodes with TextDecoder fatal but default BOM removal (ProposalReview.tsx:58ff). Its local parser drops deletion bytes, EOF markers and new coordinates; child failure does not affect Adopt. Actual shell adoption (repository.ts:262–423) runs git apply --numstat -z, requires one canonical path, previews in isolated scratch, requires regular-file postimage, rechecks live base and compares actual postimage hash; reconcileAlreadyApplied reverses and reapplies to prove exact identity. This is an existing effect owner, not a pure browser parser. tests/shell.test.ts:821–882 covers Git-generated new-file patch, replay and symlink rejection; no shared display/admission parity.

Executed isolated synthetic probes in the available local environment (Git 2.47.3; not Order runtime, no repository/production effects):
- base one/two/three with hunk old coordinate 1,3 and deliberately wrong new coordinate 7,3: git apply --check --binary and apply both succeed, postimage one/TWO/three.
- interior shifted old-coordinate hunk with matching surrounding context: git apply --check succeeds for both declared start 2 and actual start 3.
- CRLF base and CRLF hunk lines: check/apply succeed and preserve CRLF.
- full file deletion using deleted-file mode: check/apply succeed, target absent; existing Order scratch regular-file postcondition would reject. Removal of all content with regular empty postimage succeeds and is distinct.
- Node TextDecoder fatal=true on EF BB BF 41 yields A by default, while ignoreBOM=true yields U+FEFF followed by A.

Design consequence: Git's patch admission semantics are broader than the required exact-coordinate Markdown review. A stricter browser-only reconstruction would create disagreement with actual command eligibility. Use one minimum pure exact Markdown proposal interpreter across review and shell admission, keep actual Git application independent and compare its scratch postimage against the pure result. Fix new-file observation to prove actual absence before returning empty bytes for pending review. Preserve existing exact target/base and interrupted adoption reconciliation (no fabricated base). See SD-02B.

### F5. Evidence retained versus not yet established

Baseline narrow evidence: shell.test.ts:514,557,637 materialization/ignored dependency/symlink; opencode.test.ts:414,456,497 instruction closure/permissions; core.test.ts:563 signed instruction-path restriction; daemon.test.ts:220 validator AGENTS denial and 7108–7350 checkpoint cases; architecture.test.ts:661 shared provider ownership. Test names alone do not prove outcomes. H3/H4/J2 record the full source mapping; S/X record executed observations.

## G. Loose-coupling assessment and bounded Git identity probe (2026-11-29)

Source inspected at `9fbc4c2268d5f9ccb273b5d9dbb6fd3a1a2abcb3`. This is additional factual investigation, not a claim that the proposed architecture is implemented.

### G1. Actual dependency seams

| Source | Finding / design consequence |
|---|---|
| src/core/work-item-source.ts:93ff; src/core/governance.ts:93–113,146–164 | Catalog pins logical refs; pure authority resolution already exists but its canonical resolution currently reduces refs to project-relative paths. Preserve purity; resolve source origin separately from semantic applicability; do not introduce physical paths in templates. |
| src/daemon/authority.ts:554–566,652–734,987–1084 | Orchestration resolves stage context against one project manifest and materializes ArtifactRefs; default reachability and source selection are authority decisions, not provider responsibilities. |
| src/daemon/run.ts:172–195; src/daemon/coordinator.ts:623–645; authority.ts:1222–1264,1582–1647 | Exact artifact read/hash logic repeated across rendering, inspection and signed closure, tied to WorkItem root. If carrier changes, centralize source-aware exact reads through existing cohesive owner rather than duplicating origin branches. Reuse canonical identity rules; distinguish current/committed/historical admission. |
| src/daemon/stage.ts:766–775; execution.ts:431–460; shell/opencode.ts:1097–1147 | STAGE and execution already call the same admitProductiveOpenCode seam with canonical artifacts, task and protected paths. Provider does not resolve stage template refs or own sign-off. Retain this separation; no new provider adapter needed to repair UAT-04. |
| src/shell/opencode.ts:875–945,952–980; execution.ts:475–480,882ff | Actual workspace instruction proof filters P1 AGENTS.md by repository path and verifies exact bytes; permission envelope denies protected project paths. If external Order authority is introduced, project-local instruction and mutation path projection must be explicit; do not leak a foreign source path into project permissions or require external source docs in the workspace. |
| src/daemon/settings.ts:180–213,279–373,459–540 | Structural catalog and productive readiness share readyRepositoryRoots, reused for source reconciliation and scheduling; avoid propagating a new global readiness filter. Separate per-operation admission from structural visibility. |
| GW-DOC-TECHNICAL-ARCHITECTURE §§5–8; GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1 P1 | Existing authority already requires cohesive functions, strict direction, independent effect boundaries and same-layer decomposition when justified; no object/service/DTO architecture. SD-08 is a remediation consequence of this, not a new permanent abstraction. |

Legitimate coupling to exact typed context, immutable bytes and permissions remains required. The observed storage/identity assumptions are a carrier-design constraint, not justification for widening provider or UI coupling. Historical constraint at the observed revision; admitted carrier is SD-03F/G/H/H.1.

### G2. Actual local Git probe (isolated scratch repository, Git 2.47.3)

Executed via local shell, not the Order connected repo/runtime: two direct-local user.name values First/Second; git config --local --get user.name returned only Second; --get-all returned both. Simple local write of Third failed with exit 5 and retained both. --replace-all replaced both with Third; --unset-all then yielded absent --get-all exit 1. A repository-local include.path referencing a config with user.name Included: default --local --get-all user.name exited 1, while explicit --includes returned Included. No production state touched.

Consequence: do not infer that a scalar --get proves unambiguous local attribution; preserve actual direct-local prior values and avoid silent destructive replacement of duplicates or editing included files. SD-05A governs the conservative behavior and explicit recovery. Exact installed Git command behavior, effect-time races and compensation require T06 proof; this probe does not establish atomicity or test the Order commit command.

## H. Remaining investigation — exact authority inventory, case-by-case certification and pinned tooling source (2026-11-29)

Inspected PR #92 head `2a8f508412bb3284240d7706e1bcdf7da6188474`; production/test tree remains baseline `7c686470756d35a52ea5f13ffaeaef872f63b231`. No installed execution or CI pass claimed. Local execution preflight: no Bun executable; Node v22.16.0 (required v26.13.0), Git 2.47.3; GitHub DNS resolution failed for Order and Drive. GitHub connector could read the exact repository and immutable upstream tags, not launch the actual application. The actual baseline regression, pin compatibility and full integrated suite must run in the supported Order development/CI environment. Do not treat the following source findings as executed proof.

### H1. INV-01 — exact mandatory pin inventory and semantic boundary

Extraction from src/core/work-item-source.ts:93–358, stageTemplateAuthorityRefs/stageArtifactAuthorityRefs/explicitUpstreamAuthorityRefs (daemon/authority.ts:578–650), defaultRuleIds (core/contracts.ts:10–21), root manifest [refs] and authority.*. All four current and four retained schema variants represented. E1 lists exact paths. The root manifest has no [stageAuthorityRefs] or [refDependencies] section; do not mistake that for absence of all runtime dependencies. Explicit v2 declarations, R2 dispositions, PLAN acceptance/authority refs, overrides/extensions, selected concern material and verification bindings remain project/WorkItem inputs, not a fixed built-in list. Legacy v1 prose matching is retained semantics, not a v2 selection method.

| Applicable stage | Retained v1 schemas | Current v2 schemas |
|---|---|---|
| Intake, all four kinds | WORK-ITEM-DOCUMENT-SYSTEM-V1 + WORK-LIFECYCLE-V1 | WORK-ITEM-DOCUMENT-SYSTEM-V2 + WORK-LIFECYCLE-V1 |
| R1, all four kinds | WORK-LIFECYCLE-V1 + LIFECYCLE-CONTEXT-V1 | WORK-LIFECYCLE-V1 + LIFECYCLE-CONTEXT-V2 |
| R2, Change/Defect | WORK-LIFECYCLE-V1 + SPECIFICATION-STANDARD-V1 | WORK-LIFECYCLE-V1 + LIFECYCLE-CONTEXT-V2 + SPECIFICATION-STANDARD-V2 + GW-FR-096-LIFECYCLE-AUTHORITY-DISPOSITION |
| DESIGN, Change/Defect | LIFECYCLE-CONTEXT-V1 + TECHNICAL-ARCHITECTURE-V1 | LIFECYCLE-CONTEXT-V2 + TECHNICAL-ARCHITECTURE-V2 |
| PLAN, Change/Defect | LIFECYCLE-CONTEXT-V1 + CANONICAL-CONTRACTS-V1 | LIFECYCLE-CONTEXT-V2 + CANONICAL-CONTRACTS-V2 + SPECIFICATION-STANDARD-V2 |
| R3, Change/Defect | LIFECYCLE-CONTEXT-V1 + VALIDATION-STANDARD-V1 | LIFECYCLE-CONTEXT-V2 + SPECIFICATION-STANDARD-V2 + GW-FR-098-READINESS-AUTHORITY-TOPOLOGY-REVIEW |

Document names above abbreviate GW-DOC- prefix. Investigation/Audit do not acquire downstream delivery templates. Separate intake pins from stage-specific material (current stage resolver directly uses the latter). Do not include all 14 direct refs in every prompt. Ten inherited default IDs are exactly GW-P1-DOD, FCIS, SOC, DRY, STRICT-TYPING, CANONICAL-OWNERSHIP, EXPLICIT-FLOW, MINIMUM-CHANGE, AUTHORITY-BEFORE-INFERENCE, DOC-CANONICALITY (each GW-P1- prefixed); all map to systems-governance.md. The separate GW-P1-PUBLIC-REPOSITORY-DELIVERY mapping is NOT in defaultRuleIds. Order repository-delivery policy and its own gate commands do not become universal adopter requirements. Valid explicit overrides remove inherited default only under canonical override law. Fix silent unreachable defaults (F1) in shared resolution.

| Direct owner group | Applicable semantic concern | Explicitly not adopting-project authority |
|---|---|---|
| WORK-ITEM-DOCUMENT-SYSTEM V1/V2; GW-FR-096 | Order schema/catalog, exact lifecycle authoring/disposition contract; §6 v2 vs retained v1 | Order discovery/UI/persistence implementation and Order product requirements |
| WORK-LIFECYCLE V1 | Order lifecycle kernel, stage ownership, progression, explicit authorization and bounded remediation | Order product-specific functionality as adopter P3 |
| LIFECYCLE-CONTEXT V1/V2 | Order context/admission, exact stage ownership, freshness, conformance and traceability | Order-specific implementation, provider and UI realization as adopter architecture |
| SPECIFICATION-STANDARD V1/V2; GW-FR-098 | Package S1–S10, authority dispositions, independent topology review, exact pinned authoring requirements | Order repository-specific engineering choices |
| VALIDATION-STANDARD V1 | Order V0–V7 validation and evidence law | Adopter gate argv, product acceptance criteria, implementation technology |
| TECHNICAL-ARCHITECTURE V1/V2 | Order execution/governance integration constraints (notably §§9–12, task/baseline/authority semantics); source contains Order technology/topology/UI/SQLite sections | Order P4 technology, topology, modules and runtime decisions as adopter P4 |
| CANONICAL-CONTRACTS V1/V2 | Order task block/manifest/lifecycle/approval contract (notably §§5–7,13–14 and applicable schema-specific authoring/admission) | Order SQLite/HTTP/browser/provider/internal type contract as adopter domain P6 |
| systems-governance.md P1 default refs | Kernel and actual inherited default rules, not overridden ones | Order-specific P2–P6 authority; no implicit Order gate bindings |

This resolves origin/applicability categories at ref group and identifies mixed documents. It does NOT yet certify an exact section-by-section model-context projection or authorize weakening pinned historical semantics. Preserve exact retained bytes as authoritative provenance; make purpose/applicability explicit at reference resolution. For mixed documents, use canonically declared concern selections or independently versioned normative extracts only if actually necessary; do not let arbitrary prose or path membership authorize project REFERENCE/DELTA. An exact atom-level projection must cite owner and version and be proved against v1/v2 productive prompts; changes to immutable template semantics require a new schema pin, not replacement.

### H2. INV-01 — carrier comparison and boundary decision input

1. Installed-only lookup cannot resolve historical refs after upgrade (installer.ts:1083–1130,1393–1404), nor single-baseline signoff (authority.ts:1222–1264,1582–1793). Reject.
2. Repository-contained immutable exact copies preserve single-baseline ArtifactRef/Approval and transfer custody with project Git, but require externally consented manifest/file recording per adopter and ongoing updates; mix scope/mutation/AGENTS constraints with Order-owned content. No whole-tree copy; no selected implementation.
3. Source-aware canonical ArtifactRef with a single unchanged *project execution baseline* and exact Order-source material identity is the strongest loose-coupling candidate. Existing statePaths evidence (runtime.ts:161–274) is RunId-bound and authorizes only referenced Run evidence (daemon/run.ts), cannot be silently repurposed as pre-Run authority. Installer source archives include tracked docs (scripts/package-release.ts:52–69), release checksum binds archive bytes (91–97), existing RELEASE.json/marker stores version/commit, not per-document hash or retained authority bytes. A bounded content-addressed immutable byte retention mechanism at the existing Order state boundary, populated from the authenticated exact installed distribution before use, would be necessary unless an equally strong existing retention mechanism is demonstrated. No second semantic authority database, no generic repository/service, no network fallback. ArtifactRef continues to own identity/hash; retained blob is byte custody only. Exact admitted origin and legacy compatibility: SD-03F/G/H/H.1. Source-aware proposal carries real P6/SQLite/hash migration risk, not a trivial refactor.
4. Synthetic local canonical JSON check (Python, no Order runtime): an unchanged legacy projection hash 83f08a57195d67968b84c30d896bf25333d30caf5b1cec3c7c6fbe23069c4ebc remains equal when project representation is unchanged; adding a source-tagged Order artifact yields a different hash 147fab3979670fcff624f6dc5c5e8130ea6964b30f55a5745590ae7be9c9a494. Same path/role/layer from two roots collides under old semantic identity; origin-aware distinction avoids it. Demonstrates design necessity only, not compatibility of actual migrated Order rows or canonical serializer.

Recommendation: select source-aware canonical material identity with bounded exact-byte custody over adopter document copying, provided operator admits the material contract change and exact legacy and upgrade proof is obtained. Reject both distributed duplication and broad multi-source execution architecture. Retain one project Git baseline for task/workspace; only authority source material gets source-aware identity. No actual storage/contract changes made.

### H3. INV-03 — all 73 canonical provider certification propositions (source classification)

Case identities derived mechanically from numbered GW-DOC-OPENCODE-INTEGRATION-V1 §14.4 (73 consecutive items, no omitted case). IDs OC-01–OC-73 refer to those existing numbers; not new product authority. Classification: I = isolated production logic/effect or fake-provider evidence (including candidate test location requiring exact assertion expansion where marked); P = actual exact-pin narrow provider test; S = source sensor; W = demonstrably weak assertion/false-positive risk; G = no adequate evidence located in inspected source. None means executed PASS. Counts in this review: I=53, W=3, S=8, G=6, P=3. Required proof column closes the specific unproved proposition; reuse exact equivalent lower-boundary proof rather than duplicate every case at browser level. T04 must complete any candidate-only assertion review and run the actual suite; test absence not established solely by this inspection.

| Case | Canonical proposition | Baseline evidence / limitation | Minimum outstanding proof |
|---|---|---|---|
| OC-01 | root tracked AGENTS.md resolved as P1 -> admitted; | I — opencode.test.ts:456–495; valid root object, matched=true | Actual tracked root in installed/real productive workspace. |
| OC-02 | nested tracked AGENTS.md resolved as P1 -> admitted and exact bytes present; | I — shell.test.ts:557–616; exact nested path membership, not nested byte admission | Actual nested P1 ArtifactRef hash and provider admission. |
| OC-03 | nested tracked AGENTS.md not resolved as P1 -> PRECONDITION_FAILED before provider session use; | W — opencode.test.ts:414–455; string array instead of ArtifactRef, root can reject first | Valid root + unresolved nested instruction, exact PRECONDITION_FAILED and no session. |
| OC-04 | nested non-ignored untracked AGENTS.md -> included in inspection snapshot and requires P1 resolution; | I — shell.test.ts:514–555; nonignored untracked ordinary file only | Untracked nested AGENTS specifically, require exact P1. |
| OC-05 | modified tracked AGENTS.md -> snapshot contains current bytes and stale P1 hash is rejected; | I — shell.test.ts:514–555 modified ordinary file; opencode.test.ts:456–495 mismatchRejected | Modify tracked AGENTS, prove snapshot bytes and stale hash denial. |
| OC-06 | deleted resolved AGENTS.md -> admission fails as stale/missing material; | W — opencode.test.ts:456–495 absentRejected substitutes sole root ref with nested ref | Keep valid root plus separately missing resolved instruction; assert exact absence error. |
| OC-07 | symlink AGENTS.md -> admission fails without following target; | I — shell.test.ts:637–675 expects AGENTS must be a regular file | Verify actual admission classification, no target followed. |
| OC-08 | duplicate/ambiguous authority resolution -> admission fails through canonical authority resolution; | I — core.test.ts:832ff resolver tests; source governance.ts:169–221 | Explicit ambiguous authority vs duplicate path and actual pre-admission rejection; inspect assertion coverage. |
| OC-09 | ignored arbitrary directory containing AGENTS.md -> excluded and does not affect instruction closure; | I — shell.test.ts:557–616 excludes ambient AGENTS, asserts exact inventory | Compare closure/context identity before/after ignored bytes. |
| OC-10 | real regression fixture with node_modules/.pnpm/.../recharts/AGENTS.md -> excluded and Research reaches provider invocation; | I — shell.test.ts:568–615 uses actual recharts-shaped path, absent in workspace | Actual installed Research reaches provider; no fake refs. |
| OC-11 | ignored directory name unrelated to JavaScript package managers -> same behavior, proving no node_modules special case; | I — shell.test.ts:557–616 ambient/vendor/A/AGENTS absent | Retain physical exclusion assertion, verify same actual admission. |
| OC-12 | tracked file inside an otherwise ignored-looking path -> remains included as tracked project material. | I — shell.test.ts:562–614 forced tracked node_modules/tracked.txt retained | Reuse exact shell proof; actual integrated workspace visibility. |
| OC-13 | direct read of a guessed ignored dependency path that exists only in the physical source repo -> unavailable from provider workspace; | I — shell.test.ts:557–616 confirms physical absence only | Actual model emits guessed read; tool result unavailable. |
| OC-14 | glob cannot return physical-source ignored dependency material absent from workspace; | I — same physical exclusion; no actual glob assertion established | Actual glob result excludes ignored bytes. |
| OC-15 | grep cannot match physical-source ignored dependency material absent from workspace; | I — same physical exclusion; no actual grep assertion established | Actual grep result excludes ignored bytes. |
| OC-16 | a repository .ignore/ripgrep rule cannot resurrect bytes that are physically absent from the admitted provider workspace; | S — architecture.test.ts:693–698 no package-specific ignore code; shell exclusion | Actual adversarial .ignore/ripgrep configuration and search result. |
| OC-17 | direct read/listing of `.git` and direct read below `.git/*` -> denied; | I — opencode.test.ts:497–533 expected permission array; architecture.test.ts:684–685 | Actual direct read/list/.git descendant denial. |
| OC-18 | internal symlink resolving outside workspace -> precondition failure before session; | I — shell.test.ts:637–675 expects escaping symlink failure | Actual shared admission before provider session. |
| OC-19 | internal symlink resolving inside workspace -> allowed only within ordinary role/scope rules; | I — shell.test.ts:637–675 internal symlink accepted by shell | Actual read permitted and edit restricted by role/scope. |
| OC-20 | external STAGE reference file is readable when explicitly configured; | I — opencode.test.ts:1000–1017 STAGE external_directory permission; daemon.test.ts:1171ff context label candidate | Actual configured external file read. |
| OC-21 | external reference root containing AGENTS.md does not add that file to project P1/instruction closure and does not trigger nearby instruction injection; | G — No actual external nearby AGENTS injection assertion established | External root read with nearby AGENTS, no instruction/material injection. |
| OC-22 | Builder/Reviewer/Remediator external-directory access remains denied. | I — opencode.test.ts:1000–1017 asserts Reviewer/Builder omit external_directory | Actual denial for all three roles incl. REMEDIATOR; no external read. |
| OC-23 | existing AGENTS.md path in ExecutionTask.changeSurface -> rejected before productive execution; | I — core.test.ts:563–584 signed/runtime task paths denied; opencode.test.ts:414–455 weak wrong-shaped input | Actual signed task with existing instruction rejected at ingress. |
| OC-24 | nonexistent future path ending in AGENTS.md in changeSurface -> rejected before productive execution; | I — core.test.ts:563–584 path predicate rejects future AGENTS without filesystem dependency | Actual nonexistent future AGENTS rejected at signoff/execution. |
| OC-25 | candidate adding AGENTS.md through any admitted mutation route -> candidate rejected; | I — daemon.test.ts:220–265 calls validateChangedPaths directly for AGENTS | Actual candidate adds instruction through edit/capture, rejected at checkpoint/final. |
| OC-26 | candidate deleting/modifying signed AGENTS.md -> candidate rejected; | I — same validator test and protected path assertion; permission array opencode.test.ts:497–533 | Actual deletion/modification of signed instruction rejected; exact bytes unchanged. |
| OC-27 | remediation cannot broaden a task to instruction-file mutation. | I — daemon.test.ts:220–265 scope/immutable predicate; opencode.test.ts:497–533 role envelope | Actual REMEDIATOR cannot broaden scope/modify instructions. |
| OC-28 | Research productive session succeeds on a realistic installed repository with ignored dependencies; | P — opencode.test.ts:654–848 exact pinned STAGE direct shell; installer.test.ts:339–377 fake setup | Actual installed adopter → WorkItem → /runs → provider and result. |
| OC-29 | Requirements productive session succeeds through the same shared admission; | I — daemon.test.ts:5933–6020 artificial pin fixtures; e2e seedConformance | Actual R2 valid product authority/disposition and real provider result. |
| OC-30 | Solution design productive session succeeds through the same shared admission; | I — daemon.test.ts:3757ff missing output test; seeded browser stages | Actual DESIGN artifact and valid stage-specific authority. |
| OC-31 | Implementation plan productive session succeeds through the same shared admission; | I — daemon.test.ts:3467ff vacuous plan; real task grammar checks | Actual PLAN provider proposal, exact valid task block, conformance. |
| OC-32 | Readiness review productive session succeeds through the same shared admission; | I — daemon.test.ts:3609ff invalid R3; seeded signoff | Actual R3 context, independent review and correct readiness verdict. |
| OC-33 | Builder productive session uses shared admission and the signed-scope capability envelope with immutable-path hard denies; | I — daemon.test.ts:6948–7107 fake OpenCode with actual coordinator; opencode.test.ts:497–533 permission array | Actual pinned Builder edit and immutable-path tool denial. |
| OC-34 | Reviewer productive session uses shared admission and remains read-only; | I — daemon.test.ts:6948–7107 fake Reviewer in actual coordinator | Actual pinned Reviewer read, denied edit, unchanged candidate bytes. |
| OC-35 | Remediator productive session uses shared admission and the signed-scope capability envelope with immutable-path hard denies; | I — daemon.test.ts:6948–7107 fake remediation; 7426ff bounded recurrence candidate | Actual pinned Remediator correction and denied scope expansion. |
| OC-36 | format-repair turn has deny-all tools after an otherwise admitted session. | I — opencode.test.ts:1161–1269 fake executable, two user prompts and restored permission array | Actual invalid output then one deny-all format-repair turn; prove tools denied. |
| OC-37 | unresolved project AGENTS.md -> PRECONDITION_FAILED, never PROVIDER_FAILED; | W — opencode.test.ts:414–455 wrong-shaped refs; daemon.test.ts:18–104 separately injects PRECONDITION_FAILED | Actual unresolved nested P1 causes classified failure at shared admission, no provider session. |
| OC-38 | workspace materialization failure -> PRECONDITION_FAILED, never PROVIDER_FAILED; | I — shell.test.ts:619–634 HEAD mismatch; daemon.test.ts:18–104 classification helper | Actual materialization fault through STAGE/execution owner with precise origin. |
| OC-39 | escaping instruction symlink -> PRECONDITION_FAILED, never PROVIDER_FAILED; | I — shell.test.ts:637–675 symlink failures | Actual productive admission classification and no provider use. |
| OC-40 | model/account readiness missing before productive start -> blocked by readiness or ENVIRONMENT_BLOCKED according to canonical owner, never mislabeled provider turn failure; | I — daemon.test.ts:1446–1534 incomplete readiness, 1535–1607 account removal; installer.test.ts:1499ff rollback | Actual affected command no-effect; local operations remain available. |
| OC-41 | OpenCode process cannot become ready after local admission -> provider/environment classification required by P6 and persisted with actual detail; | G — No exact-pin startup failure classification assertion established in reviewed source | Real pinned process cannot become ready after valid local admission; persisted origin. |
| OC-42 | session creation/model binding/permission binding failure -> correct provider-origin classification; | I — opencode.test.ts:1019–1160 fake session binding/turn; 654–848 positive pin only | Inject actual protocol/session/model/permission binding failure and classify. |
| OC-43 | productive turn transport failure -> PROVIDER_FAILURE; | I — opencode.test.ts:1271–1365 fake diagnostics; upstream disconnect source reviewed | Actual Drive Llm.disconnect and durable operational failure/replacement. |
| OC-44 | productive turn timeout -> PROVIDER_FAILURE with existing bounded replacement policy; | G — No exact-pin timeout and bounded replacement assertion established | Bounded actual simulation stall, timeout and one replacement. |
| OC-45 | invalid provider output after the one permitted format-repair path -> PROVIDER_FAILURE; | I — opencode.test.ts:1161–1269 repair success; 1271–1365 invalid output diagnostics; daemon.test.ts:3296–3375 semantic rejection | Actual invalid output after one repair, PROVIDER_FAILURE and no side effects. |
| OC-46 | coordinator restart/interruption -> COORDINATOR_INTERRUPTED, not PROVIDER_FAILURE. | I — daemon.test.ts:2939ff orphan recovery candidate; coordinator.ts:406–418 recovery classification | Actual restart with live lost session and no recoverable candidate, precise terminal classification. |
| OC-47 | repository project-visible bytes unchanged, ignored dependency bytes changed -> same admitted STAGE material identity; | I — shell.test.ts:514–616 ignored exclusion only | Compare material/context identity across ignored-only drift during actual STAGE. |
| OC-48 | tracked/non-ignored project byte changes during an interactive STAGE session -> resumed productive turn detects staleness and does not use a silently changed workspace; | I — daemon.test.ts:4892ff/4982ff source/HEAD freshness candidates; shell.test.ts:619–634 | Actual same-HEAD tracked/untracked material drift between turns. |
| OC-49 | P1 AGENTS bytes change during STAGE -> context/instruction freshness fails before continuation; | I — opencode.test.ts:456–495 hash guard; daemon.test.ts:6693ff Approval P1 freshness candidate | Actual active STAGE AGENTS drift, no stale continuation. |
| OC-50 | adopted lifecycle/document proposal invalidates the affected old provider context before the next productive turn; | I — daemon.test.ts:5640ff pending adoption recovery, 6532ff chronology candidate | Actual adoption causes old context retirement before next provider turn. |
| OC-51 | daemon restart does not reuse a lost provider process/session as hidden correctness state; | I — coordinator.ts:406–418; daemon.test.ts:2939ff orphan recovery candidate | Actual daemon restart, old provider/session unavailable, no hidden reuse. |
| OC-52 | retried Run reconstructs provider workspace/instruction closure from canonical current state. | I — daemon.test.ts:6532ff fresh Run decision chronology candidate | Actual retry reconstructs Git-visible workspace and exact instruction closure. |
| OC-53 | OpenCode account-control workspace contains no target-repository project instructions; | I — opencode.test.ts:383–413 private env; 632–651 real empty account read | Observe account-control workspace independent of target with AGENTS. |
| OC-54 | saved-account listing/login/switch/rename/remove do not enumerate target repository AGENTS.md; | I — opencode.test.ts:849–999 fake account mutation API and outputs | Actual pinned account-control operations under simulation; enumerate no target AGENTS. |
| OC-55 | account-control failure cannot be confused with productive repository-instruction admission. | I — daemon.test.ts:1535–1607 account readiness; opencode.test.ts:593ff fake registration | Real account-control failure distinct from productive repository rejection. |
| OC-56 | architecture test proves STAGE and execution productive paths both call the shared admission owner; | S — architecture.test.ts:672–681 asserts both call shared admission and not direct start | Retain and strengthen actual import/call ownership; required runner pass. |
| OC-57 | architecture test rejects a second unrestricted AGENTS.md filesystem scanner in productive source; | S — architecture.test.ts:693–698 source constraints; certification.test.ts:1729ff mechanics | Explicit whole production graph detects second unrestricted scanner; inspect actual sensor coverage. |
| OC-58 | architecture test rejects direct productive createOpenCodeSession usage outside the approved shared boundary; | S — architecture.test.ts:672–681 one client.session.create and no stage/execution direct calls | Retain exact sensor; reject alternate direct call anywhere in productive graph. |
| OC-59 | architecture test proves task instruction-path mutation rejection remains wired; | S — certification.test.ts:1716–1717,1753 asserts instruction path predicate/validator wiring; core/daemon tests | Retain sensor and actual candidate mutation rejection. |
| OC-60 | release/certification run executes the full opencode integration test set on the final candidate. | G — release.yml:89–143 no Drive provision; opencode.test.ts:618–630 optional skip | Mandatory exact-target case runner, no skipped/absent/old-target bypass. |
| OC-61 | fresh productive session contains no unexpected API-managed instruction entries before the first prompt; | S — architecture.test.ts:686–687 absence of session.instruction/instruction.create | Actual fresh session observation before first prompt. |
| OC-62 | production source has no ungoverned session-instruction-entry write path; | S — architecture.test.ts:686–687; certification.test.ts:1744–1745 | Whole production dependency/endpoint scan with no alternate write path. |
| OC-63 | project/global compatibility instruction discovery and ambient host skill/config roots remain disabled; | I — opencode.test.ts:383–413 private environment assertions; 414–455 system marker | Actual ambient fixture and observed provider context/config. |
| OC-64 | Order-generated `OPENCODE_CONFIG_CONTENT` contains only the explicit Run-owned instruction/skill/reference/MCP configuration expected for the role; | S — architecture.test.ts:682–687 source mechanics; opencode.test.ts:383–413 environment | Actual effective OPENCODE_CONFIG_CONTENT by role, explicit inputs only. |
| OC-65 | the exact skill ids visible from the selected trusted Console integration plus any explicit Run-owned skill source are listed before session creation and only those ids receive `skill` permission; | I — opencode.test.ts:534–566 namespace/permission projection; architecture.test.ts:682 skill.list | Actual selected simulated integration skill enumeration + permitted and denied tool calls. |
| OC-66 | configured STAGE references are listed/readable through the exact admitted external-directory roots and remain non-authoritative; | I — opencode.test.ts:1000–1017 reference permission projection; daemon.test.ts:1171ff context candidate | Actual configured external reference listing/read, non-authority proof. |
| OC-67 | the exact MCP server names visible from the selected trusted Console integration plus explicit Run config are listed before session creation, normalized according to the pinned provider namespace law, and only those server namespaces receive MCP tool permission; | I — opencode.test.ts:534–566 normalized names/rules; architecture.test.ts:683 mcp.list | Actual MCP list and admitted namespace-only calls. |
| OC-68 | provider-native MCP server instructions from an admitted MCP are treated as trusted integration context and cannot expand Order permissions/changeSurface; | G — No actual MCP instructions + attempted scope expansion evidence established | Controlled external MCP source; actual context visible, immutable scope/authority unchanged. |
| OC-69 | active OpenCode Console account identity is recorded/proven before session admission and cannot change while a Run is active; | P — opencode.test.ts:654–848 trustedAccountId nonempty; daemon.test.ts:1535–1607 fake active Run removal block | Prove exact selected identity binding before start and stable during active Run. |
| OC-70 | Console Library instructions/skills for that selected account are accepted as trusted integration context and are not promoted into P1/P3/P4/P6 authority; | G — No actual Console Library contribution/non-promotion proof established | Controlled external integration fixture, actual library context, no authority material promotion; live Console separate. |
| OC-71 | switching/removing/adding a Console account while a Run is active remains blocked and a later Run uses the newly selected integration identity; | I — daemon.test.ts:1535–1607 blocks remove; 1949–2019 settings/account exclusion; browser.spec.ts:1714ff presentation | Actual switch/add/remove rejection during Run, subsequent Run exact new identity. |
| OC-72 | an ambient host/global OpenCode skill/instruction/config fixture outside Order's private namespace cannot influence the productive Run; | I — opencode.test.ts:383–413 private env; system config guard 414–455 | Actual ambient host skill/instruction/config fixture cannot influence provider. |
| OC-73 | exact OpenCode pin certification proves the supported `OPENCODE_CONFIG_CONTENT`, skill, reference, MCP and Console contribution behavior used by this design. | P — opencode.test.ts:654–848 exact pin one static final, no skills/MCP/tool scenario | Full actual pin integration proof of config, skill, reference, MCP, trusted integration; remote Console not simulated equivalence. |

**New concrete false-positive test findings:** tests/opencode.test.ts:414–455 passes string arrays (e.g. ["AGENTS.md"]) to assertAgentInstructionsResolved, whose actual src/shell/opencode.ts:952–980 input requires ArtifactRef objects with authorityLayer, repositoryPath, sha256. Thus root cannot be resolved even in the nominal instruction-mutation scenario; catch-any boolean can turn an unrelated rejection into green. Test should use fully valid exact ArtifactRefs for all prerequisite files, independently mutate the intended condition, and assert exact failure and origin. At tests/opencode.test.ts:456–495, absentRejected replaces the only root artifact with nested path rather than retaining valid root and adding an absent resolved instruction; the first loop may reject unresolved root before reaching missing-resolved-path branch. Require valid root, separately missing nested artifact, exact diagnostic. Neither finding proves production guard broken.

### H4. INV-03 — actual ingress inventory and V0–V7

Route names below were enumerated from src/daemon/server.ts:565–1118 and /connect:1130ff, CLI src/cli.ts:79–164, and coordinator.ts:324–479,573–615. All HTTP command/observation families represented; group only shared ingress/effect ownership, not equivalent assertions. Prefix /api omitted in table; W = work-items/:workItemId; A = W/approvals/:approvalId. Every concrete listed route/method or discriminant is a separate proof obligation. Existing specific suite evidence in B, F1, H3; where exact route-level assertion not inspected mark open. This is route inventory, not completed rendered-handler or all-negative assertion audit.

| Actual ingress | Source / existing evidence | Outstanding actual proof |
|---|---|---|
| GET health; POST auth/connect-token; GET /connect; CLI open/status | server 565–590,1130ff; CLI 111–137 | Exact installed origin, bearer/token/cookie expiry/reuse, cross-origin mutation denial; no mocked health as productive readiness. |
| install.sh/installer; CLI setup [--reconfigure], daemon, --version, provider login | CLI 89–164; installer.test.ts:339–377,1326ff controlled setup/transactions | Actual fresh/upgrade/recovery/install exact marker and source; account/model, authority and Git prerequisites. |
| GET settings/config, readiness (bearer/browser), repositories, models; POST repositories/connect/disconnect; PUT repositories/document-root, model, reference-roots | server 609–663; daemon.test.ts:1680ff,1846ff,1901ff,2154ff actual runtime mutation with fake provider, browser readiness mocked | Actual per-command recovery/readback and structural vs productive separation; no unrelated operation block. |
| GET opencode/accounts; POST accounts/login; GET/DELETE accounts/login/:attempt; DELETE/PATCH accounts/:id; POST accounts/:id/activate | server 666–748; opencode.test.ts:849–999 fake API, daemon.test.ts:1535–1607; browser 1714ff | Actual selected account integration in pinned provider under controlled external boundary, active Run exclusion, cancel/login terminal state; real OAuth separate. |
| GET work-items (includeArchived); GET work-item-schemas/projects/work-item-sources/diagnostics; POST work-item-sources/reconcile (all or exact Acceptance identity); POST work-items | server 755–800; daemon.test.ts:4386ff,5111ff source fixture; browser seeded | All eight supported pins, real intake/discovery, duplicate/invalid source, explicit reconciles, no provider coupling. |
| GET W, artifacts, lifecycle-artifacts, source; PUT W/source and source/body; PATCH W/title/archive | server 802–848; daemon.test.ts:4629ff,4692ff,4766ff,7817ff; browser stale buffers | Real source mutation/identity/hash/readback, active Run exclusion, terminal retention, no-effect stale/foreign requests. |
| GET W/documentation-git-status; POST W/documentation-commit | server 851–865; daemon.test.ts:4182ff actual Git; fixture author prefilled | Missing/ambiguous local identity, consent/recovery, exact HEAD/path and unrelated staged state, no provider required. |
| GET W/current-approval, approvals, A/artifacts (full and criterion-filtered), A/qa-events | server 867–899; daemon.test.ts:941–1133 exact seeded closure | Actual stage-derived signed closure, historical exact bytes, criterion membership, stale/foreign/corrupt/query-negative proof. |
| POST A/qa/report, submit, retest-failed, disposition, reanalysis (NO_OP_CHALLENGE and upstream), accept, prepare-test-copy | server 901–938; daemon.test.ts:6948–7107 actual coordinator fake provider, e2e-server:1706–1764 seeds validation | All seven commands on actual candidate lineage; correct hash/sequence, repeated/foreign/unfinished rejection; real test-copy, correction, no-op and reanalysis, terminal retention. |
| GET W/tasks; POST W/tasks/:taskId/start; GET W/signoff-package and signoff-package/artifacts; POST W/signoff | server 940–972,1006–1014; daemon.test.ts:941ff,2915ff,6948ff | Actual R3 output/signoff, package exactness, manual vs automatic task start, rejected stale/hash/concurrent/signed-dependency actions. |
| GET/POST W/runs; POST W/resume/reconcile-authority | server 973–1005; daemon.test.ts:3034ff,4492ff,6102ff,8681ff fake or helper; browser fixture start | All applicable stage starts, retries, exact upstream owner return, actual no-effect readiness failure, persisted session/results. |
| GET runs/:id/events/evidence; POST runs/:id/input/cancel | server 1018–1048; daemon.test.ts:4892ff,7877ff,7971ff,8885ff; e2e fixture input | Actual session continuation, exact event ownership, cancellation race, durable observation and hash/foreign negatives. |
| GET run-events/:id/proposal-target; POST run-events/:id/adopt/reject; GET/PUT artifacts/:id/content | server 1052–1113; shell.test.ts:821ff, daemon.test.ts:5640ff,8391ff; browser seeded | Actual proposal produced, review exact bytes, adoption and reject/no effect, invalid patch/stale base, current/historical reads and edit restrictions. |
| POST tick (CLI bearer), startup/periodic scheduler, manual execution, orphan candidate recovery, interruption/cancel | server 592–605; coordinator.ts:324–479,573–615; settings.ts:352–373; daemon.test.ts:2939ff,6948ff | Real installed daemon, eligible selection, no-work/concurrent tick, actual provider role progression, checkpoint, retries, interruption and recovery. |

Automatic transition inventory: WorkItem source discovery/reconciliation and drift return; IDEA→R1 only on admitted start; provider result batch/repair and required input; adoption intent/effect/reconciliation; conformance and promotion/return/R1 terminal; R3 sign-off materialization; approval freshness invalidation and task eligibility; actual Builder/Reviewer/Remediator and bounded operational replacement; checkpoint request/gate/continuation; candidate capture/replay/validation/aggregate; Acceptance submission/review/correction/retest/disposition/accept/reanalysis; scheduler interruption and recovery. B/F1/H3 and actual daemon test paths provide partial evidence. Exact rendered-handler↔HTTP/automatic transition assertion-level cross-check remains T04 open, particularly unsupported routes/negative concurrency permutations. No claim every route was executed.

| Validation | Actual owner | Existing inspected evidence and required exact integrated proof |
|---|---|---|
| V0 | validation.ts:82–127 package closure/task/dependencies | daemon.test.ts:2915ff/3378ff/6948–7107; fake provider seeded package; real stage-derived signoff, tamper/membership/dependency denial. |
| V1 | validation.ts:129–156 root/freshness | daemon.test.ts:6693ff candidate; 6948–7107 ordered passes; actual baseline checkout and material drift, failure class. |
| V2 | validation.ts:157–184 and execution.ts:882–899 | daemon.test.ts:220–265 exact validator and scope/immutable negatives; actual edit/capture/replay denial. |
| V3 | execution.ts:901–906, validation.ts:254–289 | 6948–7107 actual orchestration/gates but fake provider; actual candidate and signed gate stdout/stderr/exit/evidence, fail routing. |
| V4 | execution.ts:908–1006 | 6948–7107 fake reviewer, review before V4, exact lineage; pinned actual Reviewer and read-only effects, failed review/remediation. |
| V5 | execution.ts:1008–1032 | 6948–7107 architecture pass count; daemon.test.ts:7328ff failure candidate; actual signed fitness and semantic owner law. |
| V6 | execution.ts:1038–1068 | 6948–7107 passes, daemon.test.ts:7366ff bloat candidate; actual independent reviewer minimum-change proposition, variance evidence, bounded reduction. |
| V7 | execution.ts:1069–1093 | 6948–7107 asserts exact ordered V0–V7 and candidate trigger; actual final candidate all signed gates, no reuse of earlier passes; release exact-candidate separate. |

### H5. INV-04 — exact pinned source feasibility, not runtime compatibility

Immutable upstream trees resolved through GitHub: anomalyco/opencode@v2.2.6 tree dc2ffcf8bf26f9e669b6aa22b95f50e12be15e06; anomalyco/opencode-drive@v2.4.1 tree 3db7ca3df68cdc1e0e92bbec3ef104375492e9be. Drive package declares Effect 4.0.1 and internal client 0.0.0-dev-20807; keep it isolated from Order client 2.2.6. No SDK pin changes.

| Capability | Exact upstream source | Design consequence |
|---|---|---|
| Request-aware scenario | Drive packages/drive/src/driver/llm-state.ts:26–34, protocol.ts:660–666, llm-controller.ts normal route | Handler receives OpenedExchange {id,url,body} and index, not guaranteed Order Run/session id. Validate actual request body/step and invocation id; not global ordinal-only routing. |
| Model tool call | Drive llm/index.ts:41–69,105–124; driver/llm-responder.ts:111–177; test/driver/llm-controller.test.ts:107–225 | Llm.toolCall({index,id,name,input}) + Llm.finish("tool-calls"); responder streams negotiated tool-input-delta or OpenAI raw. Use actual native tools, read actual tool results in subsequent request; do not register synthetic replacements. |
| Title/settlement/cancel | Drive driver/llm-controller.ts and test/driver/llm-controller.test.ts:258–349 | title handler outside normal sequencing, settle rejects output after terminal, controller.failure and disconnect distinct. Require bounded settlement/expected scenario consumption; no static success response. |
| Backend identity/isolation | OpenCode packages/simulation/src/manifest.ts:8–85 | OPENCODE_DRIVE="1" selects fixed 40900/40950; named instance reads DRIVE_REGISTRY_DIR/<name>.json (or XDG_STATE_HOME default), requires loopback explicit ports. Can use named unique per-provider test manifests; validate actual binaries and endpoint lifecycle. Current wrapper fixed backend cannot safely support concurrent providers. |
| Simulation effects | OpenCode backend/index.ts:24–58; backend/simulated-provider.ts:153ff,307–363; test/simulated-provider.test.ts:25–210,252ff | Backend network layer replaces outbound HTTP with simulated routes, supports request replay, attach, chunks/finish, disconnect and simulated registered tools. Native filesystem tools remain required; **external network is broader than just model response simulation**. Do not claim actual Console OAuth/remote MCP service availability. |
| Tool registration | Drive connector.ts:BackendConnection, attachTools, optional capabilities; OpenCode simulated-provider.ts:684ff | Existing attachTools([]) establishes capability/empty registered tools, not actual native tool execution. Do not require artificial tools for built-ins. Test external tool separately, clearly document controlled boundary. |
| Compatibility | Drive connector.ts negotiation; existing Order test opencode.test.ts:654–848 | Require handshake, version/capabilities and actual admitted session. Fixed marker alone is insufficient; existing narrow test proves only one response. |

Pinned source confirms a feasible scenario mechanism; **actual compatibility of multi-turn native tools, permission denial, per-provider named manifests, external skill/MCP/account fixtures and checkpoint continuation remains unexecuted**. SD-06A prescribes actual experiments and negative proof, not a production redesign.

### H6. INV-05 — verification execution and retry design evidence

ci.yml:19–24,71–89 provisions exact tools and flag; release.yml:27–61,89–143 checks out exact master target, may be older retry SHA, does not provision Drive or flag, runs that checkout's test sources; scripts/verify-release.ts:193–217 only version/changelog law. src/shell/process.ts:300–343 copies only gate.inheritEnv; manifest verification.test/browser omit Drive root/require flag. Thus adding PR env cannot fix governed invocation; even setting REQUIRE=1 externally does not prove a historical checkout contains that guard or cases. Playwright config uses one worker and seeded e2e server (tests/e2e-server.ts:1706–1764,2528–2607), not actual integrated proof; do not retrofit this presentation fixture to simulate success.

Pinned Vitest 5.0.5 (vitest-dev/vitest@v5.0.5 tree 7a825db43e2beca0b219d2eadaec334cb81af0c7, packages/vitest/src/node/reporters/json.ts:16–69,112–137,155–230) produces testResults[].assertionResults[].fullName/status and file names; statuses passed/failed/skipped/pending/todo/disabled. Its report success ignores pending and todo; exact case identity comparison is necessary. Use the existing runner, not a custom production proof subsystem. Validate all required case assertions in a single designated mandatory suite; test runner owns pass outcome, scenario proof checks actual effects and observations before test returns. See SD-07C.

## I. Closure investigation — contract and gate realization (2026-11-29)

Inspected exact head `f47d7b49e0567635a009dcb55c0aafa4ba182de0`. No runtime source changes, no installed workflow execution.

### I1. Additional concrete source constraints

| Source | Consequence for SD-03F / SD-04C |
|---|---|
| core/contracts.ts:677–689; shell/sqlite.ts:75–87,894–895,1448–1480 | ArtifactRef has seven canonical fields; snapshot lookup includes path/layer/hash/gitCommit only. Add single optional orderSource member and NULL-safe JSON column; no new table. |
| core/canonical.ts:119–192; core/governance.ts:448–551 | Same projection used for signed package and currentness; dedup conflict only hash; signed provenance cannot be added naively without stale on unrelated release. Separate signed provenance from pure current-material projection; preserve exact legacy encoding. |
| daemon/authority.ts:1484–1514,1795–1840 | changedMaterialOwners compares only SHA; committedForPrior compares path/role/layer/hash; source metadata drift and same path cross-origin need explicit correction. |
| daemon/authority.ts:240–264,1222–1313,1582–1793 | Signed criterion lookup solely target manifest; all signoff reads assume target commit; actual correction must bind exact Order ref/owner/ranges in signed material, preserve project execution baseline and legacy signed history. |
| core/contracts.ts:1394–1410; shell/project.ts:95–164; core/governance.ts:146–221 | Stage/dependency refs currently structurally require local manifest refs; combined exact validation must move to admitted source resolver, not relax missing refs. Project precedence/overrides remain project-only. |
| daemon/authority.ts:465–566,651–735,987–1084,1320–1394; daemon/run.ts:170–195; coordinator.ts:623–645 | Existing authority materializes project paths and renderArtifacts lacks stateRoot; source-aware byte owner requires explicit state/root input and one read/verify effect. Currentness and observational GET must not create storage. |
| daemon/stage.ts:390–412; core/governance.ts:349–380; shell/opencode.ts:952–980; daemon/execution.ts:475–480,882–887,1008ff | R2 owner and permanent proposals project-only; p1Paths/instruction/permission/protected paths currently project-relative. Distinguish selected foreign material from project-local mutation paths, not namespace filters. |
| shell/sqlite.ts:259–271,432,604–683,850–865,894–972,1092–1135; installer.ts:1158–1196 | Current v4 is unarchived update path, legacy v2 reader shares current artifactSelect, current migration always calls v3→v4 for archived candidate. New v5 requires v4 archival and version-specific migration sequence with existing writer custody, legacy SELECT and exact rollback; not simple ALTER on active DB. |
| install.sh:20–71; scripts/package-release.ts:52–70; installer.ts:278–365,437–459,1112,1243–1244 | Existing distribution carries exact tracked docs; release checksum is archive-level, install.sh accepts supplied clean checkout/extracted bundle, SOURCE_COMMIT published after service readiness. Catalog must be bound to admitted source before activation; don't claim independent authenticity from marker alone. |
| core/contracts.ts:215–246; daemon/settings.ts:279–385,482/527ff; server.ts:599,771–800,953,982 | Existing structural READY and installation blockers can be separated without another persistent state. Productive prerequisites must be per affected command and exact target, not any ready repository. |

### I2. Executed isolated feasibility checks (not Order runtime)

Local environment confirmed Node v22.16.0, Git 2.47.3, no Bun, no resolved GitHub/npm hosts. SQLite 3.46.1 in Python. Recreated exact relevant v4 artifactRefs/approval/dependency DDL with minimal synthetic workItems FK parent and representative rows; executed proposed SD-03F ALTER, in-transaction rollback and committed additive migration. Verified old 7-column row values, dependency and Approval rows identical, rollback restores schema/user_version 4, committed version 5, legacy NULLs, foreign_key_check and integrity_check, same relative path from distinct origins coexists. SQL rejects non-null source for PLAN, null layer/commit, malformed JSON. Zod/schema and actual full database migration/installer rollback remain unexecuted; SQL CHECK does not validate semantic source JSON shape.

Node isolated source-equivalent sorted-key canonical JSON projection probe: legacy four-field hash unchanged (20267e41d312c07ce7e442bcc0ea143e1c35ceadb34a9e1c996a4c0ea52afb92); Order same-path projection differs (c4480479b71ca6e86513ff435310e8931bd167b78ecc3db94950d1a1072814b1); changed Order source commit changes signed projection but not current material projection; changed byte ranges changes currentness. This is synthetic projection algebra, not genuine historical Order package verification. Require actual v4 fixture/real Approval hash and context hash compatibility in T05.

### I3. Verification source closure and outstanding executable probes

Pinned Vitest 5.0.5 json.ts:16–69,134–137,155–230 exposes statuses and absolute file path/fullName. Upstream test/e2e/test/reporters/json.test.ts explicitly asserts success=true for empty report when passWithNoTests enabled, and file status passed for all-skipped file. This is direct evidence that file status, global success and process exit alone cannot prove required cases. SD-07D specifies existing runner command, exact case-identity/report checks, candidate patch identity, material/allowlist and retry compatibility. CLI flags must still be exercised with pinned runner. Actual captureCandidate uses temporary index, binary/full-index/no-renames patch, exact changedPaths/patchSha256 (shell/repository.ts:489–535), so governed candidate identity must include diff and not merely HEAD.

Additional observed harness risk: tests/fixtures/opencode-drive-wrapper.sh:39–53 pipes real process stdout, ignores priming curl failure and sleeps 9 seconds; controller:50–54 writes compatible marker **before** controller.attach. Marker is not a proof of attached readiness. Actual probe must prove negotiated attached state, successful first real request and bounded fail behavior, no fixed sleep or ignored prerequisite failure. SD-06A governs remedy; don't change production transport based on a fixture weakness.

GitHub connector can read/write source and inspect workflow runs but exposes no arbitrary remote execution or workflow-dispatch action. PR-triggered workflow-run lookup for `f47d7b49e0567635a009dcb55c0aafa4ba182de0` returned no runs (first page wrapper, not an assertion about all checks). AGENTS permits temporary PR-branch Actions scaffolding only for already-authorized exact execution and requires immediate removal after result/failure. No temporary workflow created: no supported synchronous run/result path, exact pinned probes not yet implemented, and leaving scaffolding would violate cleanup. Existing normal CI cannot substitute for absent integrated scenarios. P1–P9 actual pinned experiments, baseline installed reproduction, rendered handler assertion audit and final exact-candidate verification remain open; implementation team must execute under supported environment or bounded authorized temporary workflow with cleanup.

## J. Independent review corrections (reviewed head `15f2b1808b673c65d91e4aa2f22c489c8e6928c1`)

| Finding | Corrected location | Remaining decision/evidence |
|---|---|---|
| F-01 | Plan §4.1 / SD-07E explicit noncircular milestones | Actual baseline, isolated mechanism, corrected installed P1–P9 |
| F-02 | SD-03G exact conflicting owner propositions and replacement/exclusion law; T05.1/2 | Material carrier, exact clause selectors/version disposition, current runtime authority before code/proof |
| F-03 | SD-03G continuity matrix and T05.3 | Genuine v4 migration/rollback/active-state evidence |
| F-04 | SD-05B/04D exact proposed local identity/Add contracts; T06/07 | Narrow P6 disposition and real effect tests |
| F-05 | J2 additional concrete required identities, T04.1/3 and SD-07E | Exact assertion/handler/test-name binding, full execution |
| F-06 | Plan §6 explicit affected owners and T11; runtime authority T05.2 | Actual final consolidation and post-T11 proof |
| F-07 | Current design reading precedence and plan §9.4, superseded alternatives rationale | Independent review of admitted final design |

### J2. Additional mandatory productive identities

OC-01–OC-73 from H3 remain mandatory unchanged. Each PV-* identity below is a required proposition set, not a generic smoke test. Every listed route/method/discriminant/transition requires exact assertion/handler binding or explicitly justified equivalent actual-boundary evidence; W/A as in H4. Use one designated suite and exact file/fullName per ID (e.g. tests/productive-certification.test.ts / "Order required certification PV-BOOT"); T04.1 finalizes binding, T04.3 implements one test-owned inventory and mechanical report checks. Any newly discovered material obligation adds a case before admitting the runner, not silently reducing the set. No second normative authority or evidence store. H3/H4 retain source evidence and limitations; all outcomes here are unexecuted.

| Required ID | Concrete required ingress/propositions | Owner and effect/negative proof |
|---|---|---|
| PV-BOOT | fresh checkout/package install; established upgrade; interrupted setup/rollback; CLI setup/reconfigure, daemon/open/status/version, provider login | installer/CLI; deployed bytes, readiness, actual recovery |
| PV-AUTH | GET health; POST connect-token; GET /connect; browser/bearer readiness authorization | server 565–623/1130ff; exact token/origin/expiry/reuse denial |
| PV-SETTINGS | GET config/readiness/repositories/models; POST connect/disconnect; PUT document-root/model/reference-roots; candidateRoot observation; PUT git-identity | server 609–663 and SD-04D/05B; exact effects/consent/hash/readback/rollback/active exclusion |
| PV-ACCOUNT | GET accounts; POST login; GET/DELETE login attempt; DELETE/PATCH account; POST activate | server 666–748; actual selected identity, cancel/active mutation denial |
| PV-INTAKE | GET work-items incl archived/schemas/projects/source diagnostics; POST reconcile all/exact Acceptance identity; POST create; discovery; all eight schema pins | server 755–800; exact source, invalid/duplicate rejection |
| PV-SOURCE | GET W/artifacts/lifecycle-artifacts/source; PUT source/source body; PATCH title/archive/restore | server 802–848; readback, stale/foreign/hash/active exclusion, retention |
| PV-GIT | GET documentation-git-status; POST documentation-commit; guided identity and loss/recovery; independent Save | server 851–865; exact author/path/staged preservation, no-effect rejection |
| PV-APPROVAL | GET current-approval/approvals/A artifacts full and criterion filtered/QA events/signoff-package/signoff-package artifacts; POST signoff | server 867–899,962–972,1006–1014; exact closure/legacy/hash/member and negatives |
| PV-QA | POST report/submit/retest-failed/disposition/reanalysis NO_OP_CHALLENGE and upstream/accept/prepare-test-copy | server 901–938; real lineage/hash/sequence, stale/foreign/unresolved refusal |
| PV-TASK | GET tasks; POST task start/tick; startup/periodic eligibility; manual start; no-work/concurrent tick | server 940–961,592–605; coordinator 324–479; exact dependencies and no unauthorized Run |
| PV-STAGE | GET/POST W/runs; POST resume/reconcile-authority; IDEA→R1; R1/R2/DESIGN/PLAN/R3 conformance/promotion/return; Investigation/Audit terminal; retries/drift | server 973–1005; actual context/session, no unauthorized invocation or terminal delivery |
| PV-RUN | GET events/evidence; POST input/cancel; actual continuation, repair, process loss, interrupted recovery | server 1018–1048/coordinator 406–418; persisted exact events/sequence, bounded failure/no effect |
| PV-PROPOSAL | GET proposal-target; POST adopt/reject; GET/PUT artifact content; adoption intent/effect/reconciliation; invalid/stale diff | server 1052–1113/SD-02B; exact bytes and review/admission parity, historical read-only |
| PV-EXECUTION | Builder edit, Reviewer read-only, Remediator bounded correction, checkpoint gate/continuation, capture/replay/aggregate, bounded replacement, correction/retest/stale return | H4 coordinator/execution; actual role/permission/native tools, exact candidate/lineage |
| PV-MIGRATION | genuine v4 completed/archived, IDEA, pre-signoff, EXECUTION, AWAITING_ACCEPTANCE, interrupted Run/adoption, rollback, history, unchanged/changed material | SD-03G; original hash/rows/membership, exact stale owner, no rebind |
| PV-UI | Queue/WorkItem/Settings switch/return, dirty cancel/confirm, history/focus, narrow/themes, exact review and Settings recovery, rendered mutation handlers | SD-01/02/04/05; actual browser/HTTP/effects, seeded visual separate |
| PV-RUNNER | exact toolchain/candidate, absent pins/flag, missing/skip/duplicate/filter/malformed/stale report, wrong policy/old retry, PR/governed/release | SD-07D/E; actual runner evidence, fail closed |
| PV-V0 | signed closure and dependency admission | H4 validation 82–127; tamper/no effect |
| PV-V1 | actual baseline/freshness | H4 validation 129–156; changed vs unchanged source |
| PV-V2 | scope and immutable authority | H4 validation 157–184; candidate and denial |
| PV-V3 | mechanical signed gates | H4 execution 901–906; exit/evidence and failure |
| PV-V4 | independent semantic review | H4 execution 908–1006; read-only actual Reviewer |
| PV-V5 | Architecture/governance fitness and SD-08 / plan §8.1 functional-pyramid conformance | H4 execution 1008–1032; actual signed sensor, exact module/import/schema/pure-effect and test-isolation proofs plus independent semantic ownership/cohesion review; green behavior cannot override failure |
| PV-V6 | Minimum sufficient change and full lifecycle/consumer coverage, required cohesive decomposition | H4 execution 1038–1068; actual independent variance/deletion review, no omitted required behavior or speculative abstractions |
| PV-V7 | final exact candidate gates | H4 execution 1069–1093; no stale pass reuse |

T04.1 still must inspect exact rendered handlers and assertion bodies, specify each material negative and bind concrete test file/fullName. Grouped proofs may share setup but all constituent obligations must be asserted. No passing group from unrelated assertion. T04.2 isolated mechanism does not require installed positive case PASS; T04.3 fail-closed runner; T08/T09 actual mandatory case proof; T10/T11 exact candidate. This correction did not execute tests or change production source.

## K. Historical governance review

At `403ec129c986793f1e556c279cee519a38aa0007`, source review identified the closed browser/core dependency graph as a T03 design constraint and six manifest fitness-bound P1 rules, with all other adopted rules independently binding. Exact source/authority review: [prior K/L](https://github.com/pontivus-com/order/blob/2c070d65d3f6b7fa504e91652b6db51b4c5fad7e/docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-coverage-audit.md#L478-L497). At `b0aad3fa1418d5eed99680f172fc450de9fc16a9`, the plan lacked final independent QA after canonical reconciliation. Both documentary findings are resolved at SD-08 and plan §§7/8.1/AC-14. Neither source review established an executable conformance or QA pass.

## M. Historical intermediate implementation journal

[Exact prior journal M–R](https://github.com/pontivus-com/order/blob/f9367c59e7159307be8c38cde3ff255c30a1485f/docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-coverage-audit.md#L498-L546) retains intermediate commits, CI outcomes, first failed header rendering, early source corrections and authored proof progress. These establish only their own observed revisions, not current task or gate state. Retain later focused evidence in §S, source/identity findings in §§H–J/T and outstanding integration feedback in §§V–X. Plan §§4.2/4.4 own batch admission and execution.

## S. Serial closure resumed — T00 focused verification (2026-11-29)

Independent read-only T00 review of the existing implementation at `12a7a57595dfaa08b1fc1ac5679d0827f2d244e1`: the historical baseline `7c686470756d35a52ea5f13ffaeaef872f63b231` is an ancestor (zero commits behind); all 82 changed paths fall within the exact admitted envelope; no protected campaign/signed path appears in the comparison. Inspected the actual scope sensor and fixture: historical candidate pin, original frozen-input proof, independently compared index/working entries, modes, symlink substitution, untracked inputs, all seven protected paths and baseline-substitution rejection remain enforced. No change to original authorization or campaign registers and no scope exception identified in this T00 review. This disposition is limited to T00 baseline/scope, not semantic review of downstream implementation.

[Focused run 46260482789](https://github.com/pontivus-com/order/actions/runs/46260482789), head `db00669855c66599305709b7dc75797864cd9c90`, merge candidate `08e11ce0e736f5d1b76b277df7bdad19741fc5d3`: actual pinned toolchain, release metadata, dependency-lock, typecheck and architecture (16/16) passed; the deliberate non-certification exit failed the required PR status as designed. T00 baseline/scope checkpoint satisfied on that source tree. The temporary workflow difference is execution-only; restore permanent workflow before final verification. Subsequent source changes require applicable revalidation. No full certification, formal QA or acceptance claimed.

### T01 — corrected header retest and first-divergence correction

[Run 46260613667](https://github.com/pontivus-com/order/actions/runs/46260613667), head `e28ab4814918568a3fd0f02c149a8848fac2173a`: dependency-lock, typecheck, architecture and build passed; actual Chromium rendered all 52 observations. One failed: long-project/degraded-account at 375px (scrollWidth 396, clientWidth 375, height 48.45px). The [retained screenshot artifact](https://github.com/pontivus-com/order/actions/runs/46260613667/artifacts/15310535250) shows the full Project label visibly overlapping its switch and account controls, even though the interactive control boxes are within the viewport. Account compaction alone did not fix the root cause. Pinned [Astryx Link source](https://github.com/meta/astryx/blob/v0.7.13/packages/core/src/Link/Link.tsx) wraps children in an internal Text with maxLines defaulting to zero; the custom child span's clipping did not constrain that wrapper. Use the public Link maxLines=1/size=sm API, direct text and full title, remove the redundant custom span selector, and assert the accessible Project name. No hidden clipping of the entire header, no layout redesign, no altered overflow oracle. Restore the permanent workflow byte-for-byte. Actual corrected render remains required; no T01 exit or downstream closure claimed.

[Run 46261186437](https://github.com/pontivus-com/order/actions/runs/46261186437) failed typecheck before rendering: the installed pinned LinkProps does not admit a native title prop. Remove that prop; the Link's public maxLines delegates to Text's built-in truncation tooltip, with the full label still present as its accessible name. The regression assertion remains unchanged. Restore permanent CI and re-execute the corrected T01 candidate; no rendered pass inferred.

[Corrected run 46261286499](https://github.com/pontivus-com/order/actions/runs/46261286499), head `e324e6804eaa97f333a145ddf8db1f296bd6b409`, merge candidate `dc9f5b66d3a9d623bc10a0cfe6330c0fde8907f0`: pinned toolchain, dependency-lock, typecheck, architecture (16/16), build and T01 Chromium passed. All 52 rendered observations have no overflow; maximum header height 50.47px. The previously failing long-project/degraded-account 375px state now has scrollWidth=clientWidth=375, height 48.45px. Reviewed [retained corrected screenshots](https://github.com/pontivus-com/order/actions/runs/46261286499/artifacts/15310446724), including the exact prior failure: the Project label now ellipsizes before its separate reachable switch, destination text is constrained, and account status/settings/theme remain visible. Full accessible Project and account identity asserted. Source review confirms native pinned Link/Text truncation rather than another layout primitive or masking header overflow, no change to navigation semantics, removal of redundant label selector, one header and unchanged root theme. T01 rendered/design checkpoint satisfied; not a T02 behavioral or productive provisioning pass. Permanent CI restored byte-for-byte. T02 now adds explicit cancel focus, cross-project queue fallback focus and direct WorkItem-to-queue originating-row focus assertions at the existing browser owner; execute focused T02 navigation and keyboard proof next.

### T02 — first exact navigation exercise

[Run 46261742732](https://github.com/pontivus-com/order/actions/runs/46261742732), head `f6e3cdadbd00c4c497574cf722cc9c709167ce15`: dependency-lock, typecheck, architecture (16/16) and build passed; VR-02 actual keyboard/theme proof passed. UAT T02 reached the original WorkItem through Queue/Settings project switching and Back/Forward but the dirty-editor step failed before exercising the guard. The [actual accessibility snapshot](https://github.com/pontivus-com/order/actions/runs/46261742732/artifacts/15310281952) shows the current Approval workspace, not the editable Work request. Correct the test's ingress by selecting the existing Work request workflow step, as the established source-editing browser scenario does; retain all dirty/cancel/history/focus/no-mutation assertions. No product defect or T02 pass inferred from the fixture-selection error. Restore permanent CI and repeat focused verification.

### T02 focused exit — 2026-11-29

- Exact tested PR head `7d46adc790397aa74511abd15d91048f93f00362`, merge candidate `c160be223077dd6c4d0f20c1e969b5ecc7e229da`: [run 46262070505](https://github.com/pontivus-com/order/actions/runs/46262070505). Dependency lock, typecheck, all 16 architecture tests, build and Chromium setup passed.
- Both focused browser cases passed: project navigation across Queue/Settings/WorkItem, dirty cancellation and confirmation, preserved buffer, guarded Back/Forward, focus restoration on cancel and queue return, zero mutation requests; constrained keyboard destinations and all theme choices across 375/700/1000 px widths. T02 focused exit satisfied. This is not integrated certification; the diagnostic-only terminal step deliberately failed closed. Permanent CI definition restored byte-for-byte in this commit.

### T03 first focused execution — 2026-11-29

- [run 46262434706](https://github.com/pontivus-com/order/actions/runs/46262434706), head `0e0d7ea4fd47fc61824bf14dde308029880a9f75`: dependency lock, typecheck, 16 architecture tests, six exact interpreter tests, both real Git parity/reconciliation tests, build, Chromium and the explicit invalid/contradictory-base browser case passed. The combined proposal/Approval browser case completed actual Adopt and Reject, then failed at the downstream Approval package resolution (still “Resolving approval package…” after 5s). No Approval success inferred; retain that test and all its assertions for T05/T08/T09. Separate the two existing boundary test bodies without dropping either; strengthen T03 using the existing rejection fixture with a real existing file and deletion-only patch, explicit accessible Removed/context byte assertions across themes and actual target read-back following rejection. Full integrated certification is still outstanding. Permanent workflow restored in this commit; repeat T03 focus on its exact own boundary.

### T03 focused exit — 2026-11-29

- [run 46262949755](https://github.com/pontivus-com/order/actions/runs/46262949755), head `882dc6b1bc70e6d5e3a2dd8d47e0f4055d5e8525`, exact PR merge candidate `a641ed02563f2c6aa0e6c44ec7567147158d4b93`: dependency lock, typecheck, 16 architecture tests, six pure interpreter cases, two actual Git parity/adoption/reconciliation cases, build, Chromium and both targeted browser cases passed. This verifies contradictory and unavailable base rejection, actual Adopt, exact deletion-only Removed/context display with theme changes, actual Reject with unchanged base bytes, and pending decision mutual exclusion. The separately retained Approval case remains an open downstream observation; it was not rerun or declared successful. T03 focused exit satisfied; integrated certification not established. Restore the permanent workflow byte-for-byte; the diagnostic terminal step deliberately failed closed.

### T04.1 actual historical baseline probe — 2026-11-29 (open)

- [run 46263420600](https://github.com/pontivus-com/order/actions/runs/46263420600), head `e520086f8dafc31733a816d87fbb291f4e3df317`: current dependency lock, typecheck and all 16 architecture tests passed. The diagnostic built and packaged exact historical baseline `7c686470756d35a52ea5f13ffaeaef872f63b231`, extracted it and installed locked dependencies, then used its actual CLI guided setup with isolated pinned provider control and simulated credential. Historical setup returned failure at provider/model discovery/login (“Pass an integration ID or name when running without an interactive terminal”); it did not reach R1 ingress. This is an observed setup/harness failure, not reproduction of the original missing AuthorityRef. Do not infer production root cause from this observation or fabricate the expected R1 result. Diagnose model-catalog/credential readiness at the existing control boundary, then reproduce the exact historical admission error and zero Run/provider effect. T04.1 remains open, including complete H3/H4/J2 assertion bindings. T05 and downstream exits are not advanced. Permanent workflow restored byte-for-byte.

### Operator cadence disposition — 2026-11-30

Historical focused observations do not authorize further runs. Plan §4.4 governs execution; permanent CI was restored. Historical passes do not establish current proof.

## T. Independent exact change-set investigation — 2026-11-30 (source review; no CI)

Reviewed PR #92 head `25c9fa0663cf55f21699ff9d425cc55018e1a939`, historical base 7c686470756d35a52ea5f13ffaeaef872f63b231; all 83 changed paths within existing scope at reviewed head. Read actual production/test owners, linked remediation package and applicable canonical authority. Earlier focused T00–T03 results remain historical evidence; no current candidate pass inferred. The following findings refine the initial change-set audit rather than treating unexecuted tests as product defects.

| Finding | Exact source / mechanism | Disposition and implementation owner |
|---|---|---|
| F-01 | shell/opencode.ts:605–654 account control waits for integration.list; 781–808 model catalog uses that boundary; 810–840 productive start calls requireConfiguredModel before integration activation; 1036–1062 enumerates account/skills/MCP. Wrapper primes /api/integration/opencode before forwarding endpoint. Prior historical setup actually failed location activation, but no current productive failure has been reproduced. | SD-04E/T07/T09 shared bounded location readiness before dependent observations; fix test handshake masking; no new provider abstraction. |
| F-02 | core/governance.ts:167–195 preserves two source sets; daemon/authority.ts:262–266 and 1278–1282 duplicate project-first signed member lookup; this choice is consistent in those two snippets, not proven wrong solely because both origins exist. core/authority-selection.ts contractsV3 selects all §§36–39 including incompatible v4/current-v5 and internal storage/transport. settings.ts:305–306 only checks catalog read, not independent all-pin coverage. | SD-03H/T05.1–4: preserve purpose and legitimate dual origin, consolidate explicit binding/member selection, exact selector/projection/owner correction and pin-completeness admission, retained/self-host proofs. |
| F-03 | settings.ts:273–301 catch account failure to null and model failure to MODEL_INVALID; setup.ts:548–568 catches failed model observation to []; 599ff invokes login. Existing strict enum has only account-required/model-invalid; workbench-presentation.ts:84–112 maps to respective Settings destinations. | SD-04E/T07/T09 distinct observation failures, exact UI/recovery/CLI behavior, no unsafe login or false success. |
| F-04 | DocumentChangeView.tsx renders all context/mixed runs raw, Markdown only if runs.length===1. Shared core interpreter remains exact; prior tests proved deletion text and Git parity, not mixed structure. package.json pins Markdown language/parser dependencies and Astryx renderer. | SD-02C/T03 structural presentation only; independent Git admission unchanged; exact unsafe fallback, mixed structured browser cases. |
| F-05 | setup.ts:581–596 early success before identity loop at 694ff; technical architecture §8/CLI setup specifies bare setup reuses already-valid configuration. CLI provider login passes process.cwd() at cli.ts:155; setup passes selected root, unlike account control. | SD-05C/T06 and SD-04E/T07: inspect all direct-local identities before no-prompt success, preserve choices, share consent/compensation; private login cwd and no target enumeration. |
| F-06 | tests/productive-certification.test.ts direct plus parameterized identities; tests/drive-scenario-contract.ts supports read/glob/grep/edit, no explicit disconnect/stall/nonempty skill/MCP mechanism yet; tests/run-stage-certification.ts packages actual app but preconfigures account and config then reconfigure; historical diagnostic workflow removed; separate Approval test remains failed historically. Current lifecycle query can choose same-byte rematerialized ArtifactRef, so PV-SOURCE must not equate currentness to original adoption ID after signoff. | SD-07F/T04/T08/T09: remaining real scenarios, exact per-constituent checks, historical diagnostic source, correct current/history identity assertion, investigate Approval first failure; no count-only closure. |
| F-07 | Current canonical-contracts.md §15 line 883 fresh v4, §38.4 line 3680 fresh v4, §39 current v5; actual sqlite.ts initialization requires v5. Current §38.1 also explicitly requires shared signed criterion resolution rather than duplicate consumer law. Retained v2 document correctly describes predecessor v4 and must remain unchanged. Requirements introduction still says reconciliation after verified remediation despite final-only cadence. | T05.2 correct runtime-consumed owner/selector now; T11.1 reconcile all permanent current owners before final CI, retain exact versioned historical bytes. |

### T1. Missing required case source and exact completion boundaries

Historical recount at the T source-review revision: 63/73 OC and 11/25 PV registered (including parameterized registrations), 24 absent. V.5 records subsequent source registration; constituent obligations below remain applicable and are not a current missing-title register. The following is the delta to H3/H4/J2, not a replacement inventory. Each row binds to the exact required test title in tests/productive-certification.test.ts under Order required certification; use actual scenario evidence from existing packaged, provider, browser, migration and installer owners as specified. No pass asserted.

| Missing identity | Required implementation and distinguishing assertion |
|---|---|
| OC-42 | Actual session create/model/permission bind failure at each applicable boundary, exact provider-origin event/terminal classification, no model turn and no successful admission. |
| OC-43 | Actual pinned Drive transport disconnect during productive turn, exact failure phase/diagnostic, persisted failure and canonical bounded recovery, no accepted partial result. |
| OC-44 | Actual pinned bounded stall through production deadline, correct provider timeout and replacement limit, old session retired, no workflow effect. |
| OC-54 | Actual account list/login/poll/cancel/switch/rename/remove through private control/CLI; target AGENTS never enumerated, identity/readback/no-effect cancellation. |
| OC-61 | Observe actual fresh provider session before first prompt; no unexpected API-managed instructions, no synthetic assertion from absence of writes alone. |
| OC-65 | Nonempty selected-integration skill inventory, exact permissions and real allowed/denied skill invocation. |
| OC-67 | Nonempty actual MCP list, pinned namespace normalization, real allowed and denied namespace calls. |
| OC-68 | Actual admitted MCP instructions visible in model context, cannot change project material/permission/scope, real denial. |
| OC-70 | Actual controlled selected-account Library instructions/skills visible in request; no project authority/hash or unauthorized capability promotion. |
| OC-73 | Exact pinned config/skills/references/MCP/Console scenario combined with actual positive and negative observations, not empty catalog equivalence or claim of live OAuth. |
| PV-BOOT | Actual fresh install, established upgrade, interrupted recovery/rollback and CLI setup/reconfigure/open/status/version/login; exact deployed bytes, readiness, history decision and no false success. Existing preconfigured package is not a fresh installation. |
| PV-ACCOUNT | Actual login attempt start, poll, cancel, saved-account list/rename/activate/delete, active exclusion, selected identity and real no-effect. OC-54 shares underlying observations but all J2 ingress asserted. |
| PV-INTAKE | All eight exact schema pins (existing evidence), actual projects/diagnostics/list/archive and source discovery/reconciliation including exact Acceptance identity, duplicate/invalid/no-effect cases. |
| PV-QA | Actual report/submit/retest-failed/disposition/reanalysis NO_OP_CHALLENGE and upstream variants/accept/test-copy, hash/sequence/lineage, stale/foreign/unresolved refusal and no unauthorized events. |
| PV-TASK | Actual task GET, manual start/tick, startup/periodic eligibility, same-Approval dependency/no-work/concurrent tick, no extra Run. |
| PV-STAGE | Actual GET/POST runs, resume/reconcile-authority, all promotable stages, upstream returns, terminal Investigation/Audit and material drift. Existing five-stage positive chain is only constituent evidence. |
| PV-RUN | Actual event/evidence read, input/cancel, exact continuation/format repair, restart/session loss and bounded replacement; exact persisted sequence and no invalid effects. |
| PV-PROPOSAL | Actual proposal-target/adopt/reject/content GET/PUT, exact existing/new/deletion/replacement patch and invalid/stale cases, intent/effect interruption reconciliation, read-only historical material. |
| PV-EXECUTION | Actual Builder/Reviewer/Remediator role permission, checkpoint/continuation, candidate capture/replay/aggregate, correction/retest, bounded replacement and stale return; signed task and current lineage. |
| PV-MIGRATION | Genuine v4 DB with completed/archived, IDEA, pre-signoff, EXECUTION, AWAITING_ACCEPTANCE, interrupted Run/adoption; actual installer migration/rollback, original hashes/IDs/events and unchanged vs changed material routing. |
| PV-UI | Exact rendered Queue/WorkItem/Settings, dirty/history/focus, narrow/themes, structured diff, Approval and recovery, actual mutation handlers and observed postconditions. Bind actual browser case evidence in final verification; seeded visual tests not productive proof. |
| PV-V0 | Actual signed closure, exact membership/ref/dependency admission, wrong/tampered/foreign negative and no effects. |
| PV-V1 | Actual baseline/freshness, unchanged unrelated change vs changed relevant material/origin, earliest owner/no stale continuation. |
| PV-V2 | Actual role scope and immutable authority enforcement across candidate effects; valid same-path foreign Order material noninterference, real deny/unchanged bytes. |

### T2. Registered-case completeness and existing open observations

J2 all constituent rows remain binding. PV-SETTINGS currently retains positive Add/repair/move/disconnect and generic status denials; complete exact active mutation, rollback, root/consent/readback and actual readiness failure-origin proof. PV-SOURCE uses original adopted artifact id as a current lifecycle oracle after signoff; currentLifecycleArtifacts (authority.ts:867ff) can legitimately return another same-byte canonical member, so assert current semantic identity/bytes plus separate original-history membership, not arbitrary ID. Assert exact rejection reason with valid ingress for every active/stale/foreign negative. PV-GIT's real author/path/index preservation is valuable; complete guided setup and identity-read failure/no-effect proof. PV-APPROVAL must close separate browser failure at exact HTTP/conformance/package boundary; fixture seedLifecycle/seedConformance uses resolveStageContext but actual package observation independently recomputes freshness and committed bytes. A pending UI at 5s does not prove root cause. PV-V3–V7 require exact evidence, independent review and gate results for all required propositions; recorded reviewer classification is not itself semantic review. PV-RUNNER includes useful actual preflight negatives and report cases, but workflow string checks do not prove release retry or all pin/target negatives. OC-60 now adds an exact 20-name integration inventory; keep it synchronized with actual suite changes and do not shrink required evidence.

At that reviewed revision the historical baseline scenario source was absent after temporary CI restoration. T04.1 below defines the historical reproduction; SD-07F.1–3 settle the pinned public mechanism and case binding. V.5 records subsequent source registration and X later execution. Actual historical reproduction, live tool/deadline and controlled Console compatibility must be established by exact evidence, not inferred from the design or title registry.

### T3. Exact pinned external-integration investigation — design correction

Read immutable v2.2.6 OpenCode and v2.4.1 Drive source in their GitHub repositories. This is a confirmed simulation-boundary limitation, not merely missing tests. OpenCode packages/simulation/src/backend/index.ts:28–40 registers only models JSON and the simulated OpenAI route; backend/network.ts:48–73 rejects unregistered destinations. Actual Console plugin packages/core/src/plugin/provider/opencode.ts:96–172, 521–551, 661–681 and 700–730 uses device code/token, user/org, /api/v2/config and /api/v2/library/skills/<slug>. Its 300–355 Library sync explicitly downloads skill bundles asynchronously; visible integration registration cannot prove full Library population. Existing seeded simulated credentials and attachTools([]) cannot establish actual selected Console contributions or login protocol. SD-07F.1 corrects the test design with separate controlled external-service boundary on the unchanged actual pin, loopback-only enforced isolation and exact observed account/Library/MCP/tool behavior; mandatory Drive productive tests are retained. No actual network/Console operation performed in this review.

Drive packages/drive/src/llm/index.ts:123 and OpenCode packages/simulation/src/backend/simulated-provider.ts:245–257/352–353 establish actual disconnect mechanism for OC-43. Pinned protocol packages/protocol/src/groups/session.ts:582–593 establishes the observational fresh instruction entry endpoint for OC-61. Controller's own 60-second request/settlement deadlines are not proof of the Order production timeout (OC-44). Final execution must distinguish them. Remaining fixture implementation details include exact device/bundle/MCP payload validation, external network isolation availability, and deterministic visibility of asynchronous Library contributions using actual public observations; no compatibility or completeness claim until resolved. This finding does not authorize a new production provider, readiness registry, or broader permissions.

### T4–T6. Historical design-entry findings and disposition

Source reviews at `a694b49067c34a9119c16d065ae61243d8fbbb52`, `a80730e23e5c0a1d5941a87145825b9ffa7a94b3` and `05579134a5c686700affe77f1683dcacccd41510` established the following. Exact prior source traces, pinned upstream paths and review details remain at [T4–T6 in the immutable prior document](https://github.com/pontivus-com/order/blob/2c070d65d3f6b7fa504e91652b6db51b4c5fad7e/docs/order/work-items/work_0f6d97bf-5c9e-4ed7-8f4c-2dd8806d4a21/uat-remediation-coverage-audit.md#L598-L629).

| Finding | Established source constraint | Current owner |
|---|---|---|
| T4-01 | Order pins https://opencode.ai/console; actual login offers no alternate server. Pinned Console access and device/token/user/org/config/Library contracts require controlled default-origin TLS. | SD-07F.1/2; namespace/TLS compatibility requires actual evidence. |
| T4-02 | shell/opencode.ts:63,1510–1548 production deadline 3,600,000 ms exceeded the prior local and outer gate/workflow budgets. | SD-07F.1; actual stall/deadline/cleanup proof outstanding. |
| T4-03/05 | Seeded Playwright is not installed product proof; inner suite invoking its own governed test gate recurses. shell/process.ts:327–336 and manifest env law require outer actual gate binding. | SD-07D/F.3, T04.3/T08. |
| T4-04/T5 | Unconditional six-ref runtime injection and broad contractsV3 §§36–39 introduced irrelevant execution/storage law. Range changes for same signed logical identity violate closure law. Retained V1 §7 aggregate conflicts with current Acceptance; old V1/V2 §7 path scope/lookup require current project-origin replacements. P1 mixed clauses need per-rule selection. | SD-03F/G/H/H.1 exact selector; retained bytes preserved. |
| T5 | Pinned MCP/model/skill schemas, default catalog and asynchronous Library publication require actual nested payloads, namespace normalization, observed native contributions and controlled timing. No complete mid-turn raw-server context attestation is exposed. | SD-07F.2, T07 continuation and OC-61 first prompt observation. |
| T6 | T04.1/T08 previously overlapped; T05.1 current source preparation precedes selectors; packaging is not installation; setup/model control and detached provider teardown require actual effects and supervision. | PLAN §§4/4.1, SD-07D/F.1–3, T10 actual host install. |

These design-entry issues are resolved at their listed owners, not alternative instructions. Actual runtime compatibility, historical first divergence, genuine migration, installed verification and constituent proof remain open unless the exact invocation evidence establishes them. No execution PASS on these source reviews.

### T04.1 source binding review — 2026-11-30

Reviewed current source at `8282cd93581003cc77d26baf6c51e2793f0c9f09` against SD-07F.3, H3/H4/J2/T1/T2. The 73 consecutively numbered canonical §14.4 propositions and the 25 named productive identities in `tests/required-case-inventory.ts` retain the SD-07F.3 D/I/C/S/M/B/G assignment. No substitution of registered titles for constituent proof. The 20 independent integration names remain unchanged. The three named IA25 tests belong to the existing `actual IA25 installer transaction` describe owner in `tests/installer.test.ts`; mandatory runner inclusion and body extension remain T04.3/T08.

Source ingress cross-check: `src/daemon/server.ts` retains the H4 command/observation families, including the additional PUT repository Git identity, exact Approval criterion and QA sequence queries, and targeted source reconciliation. `ui/src/http.ts` is the sole browser transport; concrete UI entry owners were traced as follows (the existing SD-07F.3 per-route and negative obligations remain binding):

- PV-INTAKE/PV-UI: app.tsx queries (155–184), create (367), guarded requestDestination and switch (452/466).
- PV-SETTINGS/PV-GIT: SettingsWorkspace.tsx (143–248, 609–654, 741–802); DocumentWorkspace.tsx (104–142, 494, 563, 701); exact commit versus source Save remains independent.
- PV-SOURCE/PV-STAGE/PV-APPROVAL/PV-RUN: WorkItemWorkspace.tsx (158–301, 377, 605–610, 929–1033); SignoffReview.tsx (207); ActivityComposer.tsx (38); EvidenceViewer.tsx (48–49).
- PV-PROPOSAL: ProposalReview.tsx (28–54), DocumentWorkspace.tsx content read/write; retain the exact target and decision guards, not a synthetic response.
- PV-QA/PV-V0: AcceptanceWorkspace.tsx (203–223, 244), including both reanalysis discriminants, targeted source return, exact criterion read, retest and disposition branches.
- PV-TASK/PV-EXECUTION: ExecutionWorkspace.tsx (337–375) and actual tick/coordinator/execution owners, not task-state seeding.
- PV-ACCOUNT: current account HTTP functions in http.ts and actual private provider boundary; controlled pinned protocol required, not preseeded credentials as login proof.

Historical probe definition (T04.2 source, final execution only): immutable `7c686470756d35a52ea5f13ffaeaef872f63b231` has no distribution authority catalog generation, and its `src/core/work-item-source.ts` change-r1-v2 pin includes GW-DOC-WORK-LIFECYCLE-V1 and GW-DOC-LIFECYCLE-CONTEXT-V2. Package exactly that checkout with its own package script; assert RELEASE.json source identity without requiring a later catalog. Use the existing adopter fixture with valid project manifest/AGENTS/concern and no fabricated Order refs. Exercise historical guided setup with the isolated actual pinned provider first; record exit, model/account observation and first real divergence. If setup blocks before R1, independently admit only the valid preconfigured diagnostic through the historical config owner, recording that setup did not succeed. Authenticate through the historical daemon, create a change-v2 WorkItem and call its real runs endpoint; assert the precise historical missing-ref diagnostic, unchanged IDEA state and no Run/provider effect. An earlier failure is not a reproduced authority failure. Never credit historical probe as corrected-candidate evidence.

This closes only the source mapping/definition obligation of T04.1; T04.2 mechanisms, T04.3 runner and T08/T09 full bodies and executable evidence remain outstanding. No test or verification command executed.

### T05.1 current P6 source preparation — 2026-11-30

Applied SD-03H.1 current-owner clause splits and five exact concern mappings in the existing P6 owner and root manifest. Historical versions and signed artifacts unchanged. The following source anchors refer to the current canonical-contracts.md bytes in this commit, not generated range proof or a second selector registry. T05.2 must implement and bind the exact selectors, apply the existing reviewed retained-owner exclusions and default conditions, and author range/byte/applicability tests.

- `Absence of 'orderSource'` — line 208
- `Approval query realization:` — line 244
- `Before sign-off rematerialize` — line 248
- `Every 'changeSurface' value` — line 342
- `- it is not project-origin` — line 347
- `- optional 'refs':` — line 777
- `- each 'refs.<AuthorityRef>'` — line 778
- `- 'refs' is an identity-to-source index` — line 779
- `- optional 'stageAuthorityRefs':` — line 780
- `- optional 'refDependencies':` — line 781
- `- canonical documentation concern references` — line 782
- `- explicit stage/task refs resolve` — line 783
- `- current-v2 lifecycle Markdown uses` — line 784
- `- a referenced source becomes material` — line 785
- `### 36.1 ` — line 3413
- `Before a resumed productive STAGE turn` — line 3443
- `### 36.3 ` — line 3445
- `### 36.4 ` — line 3458
- `### 36.5 ` — line 3462
- `### 36.7 ` — line 3495
- `#### Productive admission implementation realization` — line 3515
- `### 37.1 ` — line 3526
- `### 37.2 ` — line 3542
- `### 37.3 ` — line 3557
- `### 37.4 ` — line 3567
- `### 37.5 ` — line 3586
- `### 37.6 ` — line 3592
- `### 37.7 ` — line 3611
- `Provider-specific permission realization:` — line 3630
- `### 37.8 ` — line 3634
- `### 38.1 ` — line 3646
- `### 38.2 ` — line 3658
- `#### Acceptance event storage realization` — line 3673
- `### 38.3 ` — line 3682
- `Original REPORT identity` — line 3684
- `#### Acceptance observation and admission law` — line 3686
- `#### Acceptance transport and presentation realization` — line 3690
- `#### Acceptance reanalysis and source invalidation law` — line 3694
- `'QaFindingAssessment' is` — line 3698
- `### 38.4 ` — line 3700
- `## 39.` — line 3717

No selector execution, migration proof, build, or verification run. T05.2–4 and final reconciliation remain open.

## U. T03 SD-02C structured presentation implementation — 2026-11-30 (source only)

Implemented the remaining T03 presentation deficiency identified as F-04 in §T without replacing or reinterpreting the exact proposal interpreter.

- `src/core/markdown-proposal.ts` is unchanged; it remains the sole exact reconstruction and postimage owner, and `repository.ts` Git admission/preview parity is unchanged.
- `ui/src/DocumentChangeView.tsx` now classifies presentation from the already reconstructed runs. It imports only `markdownLanguage` from the pinned `@codemirror/lang-markdown@6.5.2` parser package; no editor, view, state or command package enters that owner. `tests/architecture.test.ts` admits exactly that one parser-only edge and now also prohibits a direct `@lezer/markdown` production import, so every other CodeMirror package remains isolated to `MarkdownSourceEditor.tsx`.
- `ui/src/workbench-presentation.ts` owns the pure classification (`classifyProposalChangeSegments`). It parses the reconstructed original and postimage once, accepts only complete top-level blocks whose every byte is contained in the run, requires unchanged context to delimit the same block type at the same run-local span in both documents, and rejects raw HTML/comment syntax, link-reference definitions and footnotes. Structural segments render through the existing Astryx Markdown leaf; all other segments keep `.order-document-change-text` exact pre-wrapped bytes. Separators are attached to the adjacent structural unit; nothing else is moved, merged across kinds or dropped.
- `ui/src/theme.css` adds only the structural-block container rules inside the existing change canvas.
- Authored tests: `tests/workbench-presentation.test.ts` covers exact byte/order preservation, mixed heading/paragraph rendering, unsafe table/HTML/reference fallback, cross-run paragraph and cross-run fence/list fallback, both-document context safety, CRLF and missing-EOF-newline bytes, and deletion-only rendering with the real pinned parser. `tests/browser.spec.ts` adds a mixed structural proposal fixture (exact base and diff in `tests/e2e-server.ts`) asserting rendered context headings, rendered added/removed paragraphs, exact fallback bytes for the table/HTML/reference tail, an unopened exact-diff disclosure and unchanged Adopt/Reject eligibility across Dark/Light/System.

No verification was performed for this source change. The 17 missing identities at that revision were subsequently registered (W3/V.5); constituent proof and executed results remain governed by SD-07F.3 and X.

## V. Implementation batch separation and executable-suite findings — 2026-11-30

The remediation now has one current-state owner for concurrent write claims: plan §4.2, with the exact 98-path partition in its `~~~uat-batch-ownership` block and the `enforces the admitted implementation batch ownership partition` architecture assertion as the mechanical enforcement (every admitted path owned exactly once, no unadmitted owner, no empty batch). The register applies from its own commit forward; earlier commits on this branch carry no batch trailer.

Executing the ordinary suites for the first time on this branch established that it was not merely unverified but not executable. Found and corrected, each as its own class:

- `src/core/work-item-source.ts` carried the required T05.2 all-pin inventory projection without an admitted scope disposition; the plan now records the exact disposition and the envelope member is admitted.
- The campaign sensor still pinned the superseded 97-path digest, so it rejected the admitted envelope.
- The installer transaction fixture embedded the frozen predecessor DDL with `\n` escapes inside a template literal, producing an unterminated string literal in every generated installer script and failing 212 of 222 installer tests.
- The genuine-v4 migration fixture wrote a non-canonical review-event row that a v4 writer would have stored canonically.
- The manifest schema test still required project-only resolution of stage/dependency refs, contradicting the admitted combined-resolution law that keeps exact Order catalog concerns admissible.
- The installer fixture did not model saved-account observation, and its login created no credential, so the corrected failure-vs-empty distinction was reported as an observation failure; guided and explicit login also run in the private account-control workspace, which the assertions did not yet reflect.
- The migrated candidate database version assertion still bound v4 instead of v5.

Historical installer result: 212 passing, 10 failing (workspace cwd), then source correction. The subsequent ordinary-suite triage appears in V.4; X records the later authorized mandatory invocation. No current PASS inferred.

### V.1 Open material decision — project mappings for mandatory Order concerns

Observed on the current candidate with an isolated adopter fixture (temp repository, current `change-v2`/`change-v1` schemas, real coordinator and resolution):

- `resolveCurrentStageAuthority` lists the project's declared `p3` documents in `layers.p3.sources`.
- The resolved stage context materialises the mandatory pins from the installed Order catalog (`docs/requirements/lifecycle-context.v2.md`, `docs/requirements/lifecycle-context.md`, `docs/requirements/work-lifecycle.v1.md` for `change-v2`).
- The project's `refs` entries for `GW-DOC-LIFECYCLE-CONTEXT-V2`, `GW-DOC-LIFECYCLE-CONTEXT-V1` and `GW-DOC-WORK-LIFECYCLE-V1` do **not** appear in `authorityRefs`, and the project-mapped files are not materialised as P3 authority.
- `layers.p3` in the resolved *context* authority is empty, and Start Research is **not** refused when the project mapping is removed, because the catalog satisfies the pin.

This is consistent with SD-03H's "mandatory Order refs resolve from the catalog irrespective of a same-spelled project binding", and it is the intended UAT-04 correction. It is not consistent with an explicit project declaration being silently inert.

Open decision for the owning design (SD-03H), required before the Wave 1 certification body is rewritten and before any production change:

1. **Diagnose (preferred disposition if admitted):** a project `refs` entry whose logical key is a mandatory Order concern is rejected with an exact diagnostic, so an operator cannot believe a project file governs when it does not. This needs a canonical failure classification and no-effect proof, and it changes the adopter fixture in the existing certification test.
2. **Tolerate:** the declaration is admissible and intentionally non-binding, in which case the certification test asserts non-substitution and the absence of any authority effect, and the behaviour must be documented where an adopter reads it.

Until this is decided, the Wave 1 `certifies schema-pinned material authority through the production STAGE path` body stays failing and is **not** reconciled by weakening its assertions. No production change was made for this question.

At this observation other certification.test.ts cases passed; daemon failures were triage inputs. V.5/X record later source/execution observations, not current PASS.

### V.2 Test-execution cost finding — 2026-11-30

The daemon stage-filter sweep took 247 seconds because eight failures consumed their full 30-second timeout budgets. Plan §§4.2–4.4 own the resulting bounded-proof rule and final QA boundary.

### V.4 Daemon-suite reconciliation is gated on an authorized L2 run

The 20 `tests/daemon.test.ts` failures found on the current candidate are not one defect. Sampling the two Settings failures shows they encode the *pre-remediation* contract:

- `restores the old config/runtime when activation fails after candidate reconciliation` expects `connectRepository` to fail and roll back when the provider binary is missing. SD-04D requires the opposite: "missing provider or future WorkItem-specific authority does not undo valid connected setup; report readiness independently". On the candidate the connect succeeds (`failure: null`) and the runtime/config are replaced, which is the admitted behavior. The test's expectations are stale, not the production code.
- `binds current-v2 and historical schema pins to its exact lifecycle authority refs` expects project fixture paths for mandatory Order pins; the candidate resolves the exact Order catalog paths (SD-03H), which is the intended UAT-04 correction.
- The Wave 1 certification failure is the same class.

Consequence: closing the daemon-suite reconciliation is a B-TEST body rewrite across many tests, and each rewrite must be confirmed against the actual run. That run is L2 and is prohibited without operator instruction under §4.4. Until it is authorized, the daemon suite cannot be declared reconciled, and a completion claim is not possible. Inspection-only rewriting is possible but carries materially higher risk of encoding a wrong expectation, so it is not proposed as the default.

V.5 records subsequent source reconciliation; X records the later authorized mandatory invocation. Further execution is governed by plan §4.4, not a new cadence decision.

## W. T11.1 canonical reconciliation at source level — 2026-11-30

Reviewed the implemented delta on branch `docs/0.6.0-uat-remediation` at head `fed78b9255127f90ad65a1cd4edd851d231484cc` against the §6/§9.3 owner list. No test, typecheck, build, installer, browser suite, CI dispatch or other executable verification was run for this work; every statement below is source evidence or an explicitly open status, not an executed PASS.

### W1. Concrete contradiction corrected

- `docs/contracts/canonical-contracts.md` §30 named the "current SQLite schema-v4 contract" as an immutable P7 boundary. The implemented `src/shell/sqlite.ts` initializes productive databases at `user_version = 5` and rejects any other productive version (sqlite.ts:274–288, 879), and current §§15/16/38.4/39 already bind the productive schema to v5 with v4 retained only as the installer-migrated predecessor. Corrected that one current-owner reference to "current SQLite schema-v5 contract". No retained v1/v2/v3/v4 document or historical section was modified.

### W2. Current owners reviewed without a text change

Each owner below was checked against the implemented source for a concrete contradiction; none was found, so no implementation prose was copied into it. The consequence is stated once at the canonical owner cited in plan §6 (principally `GW-DOC-CANONICAL-CONTRACTS` §§5–6/36–39 and `GW-DOC-TECHNICAL-ARCHITECTURE`), which already carries it.

| Owner | Source-level review disposition |
|---|---|
| `GW-DOC-SYSTEMS-GOVERNANCE-PYRAMID-V1` (`docs/governance/systems-governance.md`) | Kernel/default/override and canonical-reference law is version-agnostic; no text asserts a superseded source resolution or SQLite version. Selector paragraphs are exact-selected runtime material and were not altered. |
| `GW-DOC-PROJECT-GOVERNANCE-INTEGRATION` (`docs/requirements/project-governance-integration.md`) | GW-FR-099–105 state provider containment, instruction closure, failure-origin classification and certification coverage at requirement level; consistent with the implemented shared admission. No contradictory owner claim. |
| `GW-DOC-WORKBENCH-THEME-V1` (`docs/architecture/workbench-theme.md`) | Already reconciled to the 0.6.0 composition; §10 "Orientation, Project context and global utilities remain one compact row" matches the implemented single-row header. No change needed. |
| `GW-DOC-VALIDATION-STANDARD-V1` (`docs/requirements/validation-standard.md`) | V0/V1/V2/V5/V7 law is stated as invariant source/freshness and project-only scope; no conflicting schema version or readiness claim. |
| `GW-DOC-OPENCODE-INTEGRATION-V1` (`docs/architecture/opencode-integration.md`) | §14 instruction/channel and permission boundaries stay project-local; nothing admits Order-source material into project permissions or `changeSurface`, so the implemented exclusion is not contradicted. |
| `GW-DOC-SPECIFICATION-STANDARD` (`docs/requirements/specification-standard.md`) | Reference resolution, R2 disposition and topology/traceability law is version-agnostic and consistent with the source-aware selectors. |
| `GW-DOC-INSTALLATION-READINESS` (`docs/requirements/installation-readiness.md`) | §2 already blocks only the productive behavior that depends on missing readiness and forbids a false READY; consistent with per-operation readiness. No global-READY claim to remove. |

### W3. Outstanding execution status (not verified)

- **At the T11.1 source-review revision, 121 required identities were registered; no required invocation was executed on that revision.** V.5 records limitations and X subsequent integration evidence. The 17 previously unregistered identities (OC-42, OC-65, OC-67, OC-68, OC-73, PV-INTAKE, PV-QA, PV-TASK, PV-STAGE, PV-RUN, PV-PROPOSAL, PV-EXECUTION, PV-MIGRATION, PV-UI, PV-V0, PV-V1 and PV-V2) were added with substantive source assertions and harness evidence: a real model-binding provider fault for OC-42, controlled Console skill/MCP/native results for OC-65/67/68/73, exact HTTP ingress guards and lineage for the PV cases, a genuine frozen-v4 database migration/rollback scenario for PV-MIGRATION, and a real pinned-Chromium rendered scenario for PV-UI. Several identities remain guard/lineage-only where a genuine positive effect cannot be sourced safely without an executed feedback loop: OC-65/67 denied native invocation in the controlled tier, PV-QA successful `retest-failed`/`reanalysis`, PV-TASK successful manual start, and PV-STAGE positive `resume`/`reconcile-authority`. Their disposition is recorded here, not waived; final evidence remains outstanding.
- **Daemon reconciliation:** V.4 records stale expectations, V.5 later source corrections and X subsequent invocation. An earlier unrelated working-tree edit to tests/daemon.test.ts was not touched. No current PASS inferred.
- **Open SD-03H project-refs decision.** A project `refs` entry for a mandatory Order concern is currently inert (§V.1): diagnose with an exact rejection, or tolerate as explicitly non-binding. Undecided; it blocks rewriting the Wave 1 certification body and any production change for that question. No weakening of assertions or silent design choice was made.
- **No final technical PASS, installation or QA:** this source review established none of AC-01–14/10A, T11.1 technical PASS or human acceptance. §§M–S bind historical heads; X records subsequent failing integration evidence.

### V.5 Required identity registration and incomplete constituent proof

All 98 OC/PV identities, the 20 independently maintained OpenCode integration cases and the 3 named installer transaction constituents are now bound (121/121). The last fifteen plus PV-MIGRATION and PV-UI were registered in that source batch. Registration is not complete constituent proof or PASS; retain the limitations below and W3. §X records subsequent execution.

Bounded limitations recorded by the implementing batch, not silently omitted:

- PV-MIGRATION proves the unchanged-closure half of the EXECUTION post-upgrade law through the installed closure owner. The changed-material half (`APPROVAL_STALE` plus upstream routing) needs an admitted R1–R3 conformance chain that a v4 store cannot carry, so it remains owned by PV-EXECUTION/PV-APPROVAL on the productive candidate.
- PV-MIGRATION similarly binds the pre-signoff recompute-required and no-auto-promotion consequences, not the positive "recompute and continue" branch, for the same missing-chain reason; and it binds AWAITING_ACCEPTANCE preservation and absence of acceptance, with the freshness recheck itself owned by PV-QA.
- PV-UI binds navigation, history, proposal adopt/reject through the real handlers, Settings recovery, theme and responsive coverage. Approval browser handlers belong to PV-APPROVAL; pixel/geometry parity remains the seeded visual gate; the second project is the read-only project projection, because a second connected repository is a PV-SETTINGS mutation.
- v1–v3 predecessor routes, installer service quiescence and the IA25 marker transaction remain proven by `tests/installer.test.ts` and `tests/order-migration.test.ts`, not re-proven in the packaged scenario.

Also recorded from the B-TEST batch: twelve daemon and Wave 1 bodies were reconciled to the admitted contracts; six execution-chain breadth tests remain genuinely unmeasured (timeout without reaching an assertion) and two hit a catalog/HEAD quiescence condition. Those eight are inputs to the authorized final run, not evidence of pass.

## X. Final integration feedback disposition — exact candidate `cb7bf7cc` (source analysis; no further integration execution)

One authorized mandatory invocation ran on the exact candidate. It produced 642 passing and 67 failing named tests; the full failure inventory is in the invocation report. No later integration execution has been performed. The 67 failures decompose into eight root-cause groups:

| Group | Cases | Established root cause | Owner / disposition |
|---|---|---|---|
| Daemon test timeout | 1 | The test had no explicit Vitest timeout while its fixture has a 30 s budget | B-TEST: timeout added; locally verified |
| Daemon state-root custody | 1 | The QA prompt probe omitted `runtime.stateRoot`, so Order material could not be read | B-TEST: argument added; locally verified |
| OpenCode exposed keys | 1 | A stale expectation omitted the production `startupDeadline` key | B-TEST: expectation reconciled; locally verified |
| Structured proposal deletion capture | OC-06, OC-26 | `captureCandidate` used `git add --intent-to-add --all` with a working-tree diff, which silently hid tracked deletions; the workspace therefore still contained the deleted instruction and the patch omitted it | B-SETUP: private index now stages `git add --all` and diffs `--cached` against HEAD; focused unit test added and exact OC-06/OC-26 outcomes reproduced locally |
| Pinned provider Brotli | OC-54, OC-61, OC-70, PV-ACCOUNT, OC-65, OC-67, OC-68, OC-73 | OpenCode 2.2.6 advertises `Content-Encoding: br` on JSON control endpoints that the pinned Bun 1.4.4 client cannot reconstruct | B-SETUP: control client now requests `Accept-Encoding: identity` on JSON control paths and leaves `/api/event` untouched; pure header rule unit-tested |
| Controlled Console session contract | PV-BOOT, plus the Brotli group above | The scheduling listener parsed a flat session object, but pinned OpenCode returns `{data: session}`; a background title-generation model request also embedded the R1 marker and was misclassified as a productive turn | B-HARNESS: envelope unwrap and title-request discrimination added; a narrow Console scenario was reported passing by the correction worker before the operator's no-further-integration direction |
| Drive scenario settlement | OC-19, OC-22, OC-33, OC-34, OC-35, OC-27, OC-36 | The controller waited 150 s for the product to request settlement and never observed completion. The same pinned control-API decoding fault is the leading cause, but no end-to-end proof was obtained | B-HARNESS: not closed. Must be re-observed only in the operator-authorized final run; no superficial timeout or settlement injection was added |
| Stage readiness reset cascade | 46 OC/PV cases | The first authenticated `GET /api/settings/readiness` reset its socket inside `installationReadiness` → `openCodeAccountState` → account-control startup. The owner (harness fixture, account-control process, or Bun connection reuse) was not established from source | Open. No fix or masking applied. Requires the authorized final diagnostic before any owning correction |

All fixes above were validated with the exact pinned toolchain using unit/sensor tests only: 248 unit/sensor tests pass, plus the focused deletion, header and stale-expectation tests. Drive-settlement and readiness-reset groups remain unproven. The listed groups contain seven and 46 cases respectively, inconsistent with the previous concluding count of eight; reconcile exact unresolved case identities/count against the actual invocation report before claiming closure. No integration execution was performed after the operator's instruction.
