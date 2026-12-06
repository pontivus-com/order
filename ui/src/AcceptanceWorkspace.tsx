import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Selector } from "@astryxdesign/core/Selector";
import { MultiSelector } from "@astryxdesign/core/MultiSelector";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import {
  Sha256Schema,
  canonicalEvidenceBytesAreExact,
  canonicalEvidenceSelectionIsExact,
  decodeCanonicalEvidenceUtf8,
  type Approval, type ArtifactRef, type AuthorityRef, type ExecutionTask,
  type CandidateReviewEvent, type RunEvent, type Sha256, type WorkItem,
} from "../../src/core/contracts.ts";
import { candidateFindingActionIsAdmitted, candidateFindingReviewStates, candidateMemberActionIsAdmitted, candidateEvidenceLineage,
  candidateSubmitIsAdmitted, candidateReviewProofMatchesHistory, deriveAcceptanceDecision, reconstructCandidateRounds, linkedSubmission } from "../../src/core/lifecycle.ts";
import * as api from "./http.ts";
import { invalidateWorkbenchMutation, workbenchQueryKeys } from "./query-keys.ts";
import { acceptanceRoundEntries as roundEntries, connectivityNoticeRequired, retainedRefreshFailureCount, resolveAcceptanceSelection, eventEvidence, lifecycleArtifactLabel, uniqueAdmissibleEvidenceRefs, type EvidenceSelection, type WorkflowMaterial } from "./workbench-presentation.ts";
import { WorkbenchAction } from "./primitives/WorkbenchAction.tsx";
import { WorkbenchConfirmation } from "./primitives/WorkbenchConfirmation.tsx";
import { WorkbenchFacts } from "./primitives/WorkbenchFacts.tsx";
import { WorkbenchNotice } from "./primitives/WorkbenchNotice.tsx";
import { WorkbenchResourceList } from "./primitives/WorkbenchResourceList.tsx";
import { WorkbenchReview, type WorkbenchReviewProps } from "./primitives/WorkbenchReview.tsx";
import { WorkbenchStatus } from "./primitives/WorkbenchStatus.tsx";
import { WorkbenchTaskPanel } from "./primitives/WorkbenchTaskPanel.tsx";

type Material = Extract<WorkflowMaterial, {kind:"ACCEPTANCE_REVIEW"}>;
type FormAction = "REPORT"|"SUBMIT"|"RETEST"|"WITHDRAW"|"RETURN"|"ACCEPT"|"COPY";
const reportEntries = (events: readonly CandidateReviewEvent[]) => events.flatMap(entry =>
  entry.event.tag === "REPORT" ? [{...entry, event:entry.event}] : []);
const formTitles: Record<FormAction,string> = {
  REPORT:"Report finding",SUBMIT:"Submit findings",RETEST:"Record retest",WITHDRAW:"Withdraw finding",
  RETURN:"Return to planning",ACCEPT:"Accept candidate",COPY:"Prepare test copy",
};
const sha256Bytes = async (bytes: Uint8Array): Promise<Sha256> => {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes.slice());
  return Sha256Schema.parse("sha256:" + [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0")).join(""));
};

export const AcceptanceWorkspace = ({workItem,material,approvals,histories,historyPending,historyError,refreshFailures=0,input,decision,
  signedArtifacts,active,onDirtyChange,onSelectMaterial,onReturnCurrent,onOpenEvidence,onOpenDocument,onOpenAttempt,onOpenWorkItem,onMutationError}:Readonly<{
  workItem:WorkItem; material:Material; approvals:readonly Approval[]; histories:readonly CandidateReviewEvent[];
  historyPending:boolean; historyError:unknown; refreshFailures?:number; input:Parameters<typeof deriveAcceptanceDecision>[0];
  decision:ReturnType<typeof deriveAcceptanceDecision>; signedArtifacts:readonly ArtifactRef[];
  active:boolean; onDirtyChange:(dirty:boolean)=>void;
  onSelectMaterial:(material:Material,focusId?:string)=>void; onOpenWorkItem:(id:WorkItem["id"])=>void; onReturnCurrent:()=>void; onOpenEvidence:(selection:EvidenceSelection,focusId?:string)=>void;
  onOpenDocument:(artifactId:ArtifactRef["id"],focusId?:string)=>void; onOpenAttempt:(taskId:string,runId:string,focusId?:string)=>void; onMutationError:(error:unknown)=>void;
}>) => {
  const queryClient=useQueryClient();
  const {approval,history,round,latest,visibleHistory}=resolveAcceptanceSelection(material,approvals,histories,input.approval,input.current);
  const current=input.current && approval!==null && approval.id===input.approval?.id && round!==undefined && round.id===latest?.id && material.roundId===undefined;
  const selectedFinding=material.findingId??null;
  const setSelectedFinding=(id:string|null)=>onSelectMaterial({...material,findingId:id??undefined},id===null&&selectedFinding!==null?"qa-finding:"+selectedFinding:undefined);
  const [form,setForm]=useState<Readonly<{action:FormAction;approvalId:string;roundId:string;sequence:number;hash:string;decision:typeof decision}>|null>(null);
  const [taskId,setTaskId]=useState("");
  const [findingIds,setFindingIds]=useState<string[]>([]);
  const [criteria,setCriteria]=useState<string[]>([]);
  const [evidenceIds,setEvidenceIds]=useState<string[]>([]);
  const [followup,setFollowup]=useState("");
  const [actor,setActor]=useState("");
  const [expected,setExpected]=useState("");
  const [observed,setObserved]=useState("");
  const [reproduction,setReproduction]=useState("");
  const [impact,setImpact]=useState("");
  const [rationale,setRationale]=useState("");
  const [outcome,setOutcome]=useState("");
  const [confirmed,setConfirmed]=useState("");
  const [feedback,setFeedback]=useState<string|null>(null);
  const [copyPath,setCopyPath]=useState<string|null>(null);
  const [pending,setPending]=useState(false);
  const [criterionPending,setCriterionPending]=useState<string|null>(null);
  const [criterionFeedback,setCriterionFeedback]=useState<string|null>(null);
  const [evidencePreflight,setEvidencePreflight]=useState<Readonly<{key:string;ready:boolean;reason:string|null}>|null>(null);
  const [discard,setDiscard]=useState<"CLOSE"|Readonly<{taskId:string}>|Readonly<{findingId:string}>|null>(null);
  const requestSerial=useRef(0);
  const originIdentity=JSON.stringify([active,workItem.id,approval?.id,round?.id,material.findingId,form?.action,taskId,findingIds,form?.sequence]);
  const currentOrigin=useRef(originIdentity);
  currentOrigin.current=originIdentity;
  const evidencePreflightKey=JSON.stringify([approval?.id??null,form?.action??null,form?.sequence??null,evidenceIds]);
  useEffect(()=>()=>{requestSerial.current+=1;},[]);

  // Preflight only the selected references. Every selected event's entire
  // reference collection must be canonical/unambiguous, its exact bytes must
  // be readable, and the text must be strictly UTF-8 representable. Late or
  // superseded responses are discarded; the form and draft stay untouched.
  useEffect(()=>{
    if(form===null||evidenceIds.length===0){setEvidencePreflight(null);return;}
    const serial=++requestSerial.current;
    const origin=currentOrigin.current;
    const key=evidencePreflightKey;
    setEvidencePreflight({key,ready:false,reason:null});
    void (async()=>{
      try{
        const selected=evidenceIds.flatMap(id=>{
          const event=input.runEvents.find(value=>value.id===id);
          if(event===undefined)throw new TypeError("selected evidence event is no longer present");
          const refs=uniqueAdmissibleEvidenceRefs(eventEvidence(event));
          if(refs===null||refs.length===0)throw new TypeError("selected evidence collection is not renderable or has ambiguous path identity");
          return refs.map(ref=>({runId:event.runId,ref}));
        });
        for(const {runId,ref} of selected){
          const bytes=await api.readEvidence(runId,ref.relativePath);
          if(requestSerial.current!==serial||currentOrigin.current!==origin)return;
          const text=decodeCanonicalEvidenceUtf8(bytes);
          if(text===null)throw new TypeError("selected evidence bytes are not strictly UTF-8 representable");
          const digest = await sha256Bytes(bytes);
          if(requestSerial.current!==serial||currentOrigin.current!==origin)return;
          if(!canonicalEvidenceBytesAreExact({ref,bytes,sha256Text:() => digest}))
            throw new TypeError("selected evidence media type or exact hash is incompatible");
        }
        if(requestSerial.current===serial&&currentOrigin.current===origin)
          setEvidencePreflight({key,ready:true,reason:null});
      }catch(error){
        if(requestSerial.current===serial&&currentOrigin.current===origin)
          setEvidencePreflight({key,ready:false,reason:error instanceof Error?error.message:String(error)});
      }
    })();
  },[evidencePreflightKey,form!==null,input.runEvents]);
  const formDirty=form!==null&&copyPath===null&&(
    [actor,expected,observed,reproduction,impact,rationale,outcome,confirmed,followup].some(value=>value.length>0)||
    criteria.length>0||evidenceIds.length>0||
    (form.action==="SUBMIT"&&findingIds.length>0)
  );
  const dirtyOwner=useRef(onDirtyChange);
  dirtyOwner.current=onDirtyChange;
  useEffect(()=>{dirtyOwner.current(formDirty);},[formDirty]);
  const [confirmRecovery,setConfirmRecovery]=useState<Readonly<{decision:typeof decision;approvalId:string;sequence:number}>|null>(null);
  const artifactsQuery=useQuery({
    queryKey:workbenchQueryKeys.approvalArtifacts(workItem.id,approval?.id??null),
    queryFn:()=>{if(approval===null)throw new TypeError("Approval identity required");return api.listApprovalArtifacts(workItem.id,approval.id);},
    enabled:approval!==null,retry:false,
  });
  const artifacts=approval?.id===input.approval?.id?signedArtifacts:artifactsQuery.data??[];
  const followupsQuery=useQuery({queryKey:workbenchQueryKeys.workItems,queryFn:api.listWorkItems,enabled:form?.action==="WITHDRAW"});
  const selectedDisposition=visibleHistory.findLast(entry=>entry.event.tag==="DISPOSITION"&&entry.event.findingId===selectedFinding);
  const selectedFollowupId=selectedDisposition?.event.tag==="DISPOSITION"?selectedDisposition.event.followupWorkItemId:null;
  const selectedFollowupQuery=useQuery({
    queryKey:workbenchQueryKeys.workItem(selectedFollowupId??workItem.id),
    queryFn:()=>api.getWorkItem(selectedFollowupId??workItem.id),
    enabled:selectedFollowupId!==null,retry:false,
  });
  const selectedFollowup=selectedFollowupId!==null&&selectedFollowupQuery.data?.id===selectedFollowupId&&
    selectedFollowupQuery.data.projectId===workItem.projectId?selectedFollowupQuery.data:null;
  const tasks=input.tasks.filter(task=>task.approvalId===approval?.id);
  let members:readonly (readonly [string,string])[]=[];
  let dispositions:ReturnType<typeof candidateFindingReviewStates>=new Map();
  let observationError=false;
  if(approval!==null&&round!==undefined) {
    try {
      const rounds=reconstructCandidateRounds(approval,input.tasks,input.runs,input.runEvents,history);
      members=rounds.get(round.id)??[];
      dispositions=candidateFindingReviewStates(visibleHistory,rounds,input.tasks,input.runs,input.runEvents);
    } catch { members=[]; observationError=true; }
  }
  const memberFor=(id:string)=>input.runEvents.find(event=>event.id===members.find(member=>member[0]===id)?.[1]);
  // Resolve only the selected round's admitted member and its explicit proof
  // references. The core round fold owns admission; this is presentation only.
  const memberProof=(id:string)=>{
    const member=memberFor(id);
    if(member?.event.tag==="TASK_ALREADY_SATISFIED")return {member,state:undefined,validation:[]};
    if(member?.event.tag!=="CANDIDATE_RECORDED")return undefined;
    const recorded=member.event;
    const state=input.runEvents.find(value=>value.id===recorded.candidateStateEventId);
    if(state?.event.tag!=="CANDIDATE_STATE_RECORDED")return undefined;
    const validation=recorded.validationEventIds.flatMap(eventId=>{
      const event=input.runEvents.find(value=>value.id===eventId);
      return event===undefined?[]:[event];
    });
    return {member,state,validation};
  };
  // A successful exact-sequence observation remains inspectable during an
  // ordinary background refresh. Current verification and mutation admission
  // still require fresh coherent proof; an actual error or mismatched history
  // removes current proof access rather than substituting historical bytes.
  const observedMemberProof=!historyPending&&historyError==null&&(!current||input.diagnostic===null&&candidateReviewProofMatchesHistory(history,input.currentProof));
  const proofAvailable=(id:string)=>observedMemberProof&&memberProof(id)!==undefined;
  const proofConfirmed=(id:string)=>proofAvailable(id)&&(!current||decision.tag!=="NONE");
  const memberMeaning=(id:string)=>{
    const member=memberFor(id);
    if(member===undefined)return "Member proof unavailable";
    if(!proofConfirmed(id))return member.event.tag==="TASK_ALREADY_SATISFIED"?"Recorded no-change result":"Recorded candidate";
    return member.event.tag==="TASK_ALREADY_SATISFIED"?"No change required":"Verified candidate";
  };
  const validationResources=(id:string)=>{
    const proof=memberProof(id);
    if(proof===undefined)return [];
    // All validation references are bound by the admitted CANDIDATE_RECORDED
    // event. Repeated references to the same immutable file are one resource.
    return [...new Map(proof.validation.flatMap(event=>eventEvidence(event).map(ref=>
      [event.runId+":"+ref.relativePath,{runId:event.runId,relativePath:ref.relativePath}] as const))).values()];
  };
  const inspectValidation=(id:string,focusId:string)=>{
    const proof=memberProof(id);
    if(proof===undefined||!proofAvailable(id))return;
    const resources=validationResources(id);
    // When a single actual evidence file is recorded, inspect its bytes. If
    // proof consists of the durable attempt events (or several files), the
    // existing exact attempt owner exposes the full proof without picking an
    // arbitrary file or inventing V0–V7 for an admitted no-change result.
    if(resources.length===1&&resources[0]!==undefined){
      onOpenEvidence({kind:"EVIDENCE",...resources[0]},focusId);
    }else{
      onOpenAttempt(id,proof.member.runId,focusId);
    }
  };
  const actionAllowed=(action:"REPORT"|"PREPARE_TEST_COPY",id:string)=> {
    const member=memberFor(id);
    try{return member!==undefined&&candidateMemberActionIsAdmitted(input,current&&!historyPending&&historyError==null,action,id,member.id);}catch{return false;}
  };
  const findingAllowed=(action:"WITHDRAW"|"RETEST",id:string)=>{
    try{return candidateFindingActionIsAdmitted(input,current&&!historyPending&&historyError==null,action,id);}catch{return false;}
  };
  const reports=reportEntries(visibleHistory);
  const report=reports.find(entry=>entry.id===selectedFinding);
  const chosenTask=tasks.find(task=>task.id===taskId);
  const chosenReport=reports.find(entry=>entry.id===findingIds[0]);
  // Offer only lineage events whose ENTIRE required reference collection is
  // canonical and unambiguous. Incompatible evidence stays inspectable through
  // the existing read-only owners, never a selectable commit reference.
  const evidenceOptions=(id:string)=>{
    const member=memberFor(id);
    if(member===undefined)return [];
    try {
      const lineage=candidateEvidenceLineage(member,input.runs,input.runEvents);
      return input.runEvents
        .filter(event=>lineage.has(event.runId))
        .flatMap(event=>{
          const refs=eventEvidence(event);
          const run=input.runs.find(value=>value.id===event.runId);
          if(run===undefined||!canonicalEvidenceSelectionIsExact({run,event,refs,allowedRunIds:lineage}))return [];
          return [{
            value:event.id,
            label:event.runId+" · "+refs.map(ref=>ref.relativePath+" ("+ref.sha256.slice(0,8)+")").join(", "),
          }];
        });
    } catch {return [];}
  };
  const sequence=history.at(-1)?.sequence??0;
  const open=(action:FormAction,memberTask="",finding="")=>{
    if(!current||historyPending||historyError!=null||approval===null||round===undefined)return;
    setForm({action,approvalId:approval.id,roundId:round.id,sequence,hash:round.event.candidateHash,decision});
    setTaskId(memberTask);setFindingIds(finding?[finding]:[]);setCriteria([]);setEvidenceIds([]);setFollowup("");setActor("");setExpected("");setObserved("");
    setReproduction("");setImpact("");setRationale("");setOutcome("");setConfirmed("");setFeedback(null);setCopyPath(null);
  };
  const stable=form!==null&&current&&!historyPending&&historyError==null&&form.approvalId===approval?.id&&form.roundId===round?.id&&form.sequence===sequence&&form.decision.tag===decision.tag&&input.coherent&&!pending;
  const eligibleReports=reports.filter(entry=>decision.tag==="SUBMIT_FINDINGS"&&decision.findingIds.includes(entry.id));
  let submitEligible=false;
  try {submitEligible=candidateSubmitIsAdmitted(input,current,findingIds);} catch {/* fail closed */}
  const nonempty=(...values:string[])=>values.every(value=>value.trim().length>0);
  const evidencePreflightReady=evidenceIds.length===0||
    (evidencePreflight?.key===evidencePreflightKey&&evidencePreflight.ready);
  const valid=stable&&evidencePreflightReady&&form!==null&&(form.action==="COPY"?actionAllowed("PREPARE_TEST_COPY",taskId):nonempty(actor)&&(
    form.action==="REPORT"?actionAllowed("REPORT",taskId)&&nonempty(expected,observed,reproduction,impact):
    form.action==="SUBMIT"?submitEligible:
    form.action==="RETEST"?findingIds.length===1&&findingAllowed("RETEST",findingIds[0]!)&&nonempty(rationale)&&(outcome==="RESOLVED"||outcome==="FAILED"&&nonempty(observed)):
    form.action==="WITHDRAW"?findingIds.length===1&&findingAllowed("WITHDRAW",findingIds[0]!)&&nonempty(rationale)&&confirmed==="yes":
    form.action==="RETURN"?nonempty(rationale)&&(decision.tag==="REANALYSE_NO_OP"||decision.tag==="REANALYSE_PROOF_UNAVAILABLE"):
    decision.tag==="ACCEPT"&&confirmed==="yes"));
  const submit=async()=>{
    if(!valid||form===null||approval===null)return;
    setPending(true);setFeedback(null);
    const base={expectedCandidateHash:form.hash,expectedReviewSequence:form.sequence};
    const human={...base,actor};
    try {
      switch(form.action){
        case "REPORT": await api.reportCandidateFinding(workItem.id,approval.id,{...human,taskId,candidateEventId:memberFor(taskId)!.id,acceptanceRefs:criteria,expected,observed,reproduction,impact,evidence:evidenceIds});break;
        case "SUBMIT": await api.submitCandidateFindings(workItem.id,approval.id,{...human,findingIds});break;
        case "RETEST": if(outcome==="RESOLVED")await api.recordCandidateDisposition(workItem.id,approval.id,{...human,findingId:findingIds[0]!,outcome:"RESOLVED",rationale,followupWorkItemId:null,withdrawalAttestation:null});
          else await api.recordCandidateRetestFailure(workItem.id,approval.id,{...human,findingId:findingIds[0]!,observed,rationale,evidence:evidenceIds});break;
        case "WITHDRAW": await api.recordCandidateDisposition(workItem.id,approval.id,{...human,findingId:findingIds[0]!,outcome:"WITHDRAWN",rationale,followupWorkItemId:followup||null,withdrawalAttestation:"NOT_A_KNOWN_UNMET_OBLIGATION"});break;
        case "RETURN": if(form.decision.tag==="REANALYSE_NO_OP")await api.requestCandidateReanalysis(workItem.id,approval.id,{...human,reason:"NO_OP_CHALLENGE",owner:"PLAN",findingIds:form.decision.findingIds,rationale});
          else await api.requestCandidateReanalysis(workItem.id,approval.id,{...human,expectedCandidateHash:null,reason:"CANDIDATE_PROOF_UNAVAILABLE",owner:"PLAN",findingIds:[],rationale});break;
        case "ACCEPT": await api.acceptCandidate(workItem.id,approval.id,human);break;
        case "COPY": setCopyPath(await api.prepareCandidateTestCopy(workItem.id,approval.id,{...base,taskId,candidateEventId:memberFor(taskId)!.id}));return;
      }
      setForm(null); await invalidateWorkbenchMutation(queryClient,workItem.id);
    } catch(error) {onMutationError(error);setFeedback("The decision could not be recorded. Refresh current evidence before retrying.");await invalidateWorkbenchMutation(queryClient,workItem.id);}
    finally {setPending(false);}
  };
  const recover=async()=>{
    if(confirmRecovery===null||pending||!current||historyPending||historyError!=null||approval===null||confirmRecovery.approvalId!==approval.id||confirmRecovery.sequence!==sequence||confirmRecovery.decision.tag!==decision.tag)return;
    setPending(true);
    try{
      if(confirmRecovery.decision.tag==="RECONCILE_SOURCE")await api.reconcileAcceptanceSource(workItem.id,approval.id,sequence);
      else if(confirmRecovery.decision.tag==="RECONCILE_AUTHORITY"&&decision.tag==="RECONCILE_AUTHORITY"&&confirmRecovery.decision.owner===decision.owner)
        await api.reconcileWorkItemAuthority(workItem.id,{expectedApprovalId:approval.id,expectedReviewSequence:sequence,expectedOwner:decision.owner});
      setConfirmRecovery(null);await invalidateWorkbenchMutation(queryClient,workItem.id);
    }catch(error){onMutationError(error);setFeedback("Authority reconciliation was rejected. Reinspect current authority.");await invalidateWorkbenchMutation(queryClient,workItem.id);}
    finally{setPending(false);}
  };
  const criterionRows=(task:ExecutionTask,refs:readonly AuthorityRef[],context:string)=>(
    <WorkbenchResourceList items={refs.map(ref=>{
      const id="criterion:"+context+":"+task.id+":"+ref;
      return {id:ref,label:ref,action:<WorkbenchAction label="Open criterion" testId={id}
        loading={criterionPending===id} disabled={criterionPending!==null||approval===null}
        onClick={()=>{void openCriterion(task.id,ref,id);}}/>};
    })}/>
  );
  const openCriterion=async(task:ExecutionTask["id"],ref:AuthorityRef,focusId:string)=>{
    if(!active||approval===null||criterionPending!==null||!tasks.some(value=>value.id===task&&value.acceptanceRefs.includes(ref)))return;
    const serial=++requestSerial.current;
    const origin=originIdentity;
    setCriterionPending(focusId);setCriterionFeedback(null);
    try{
      const resolved=await queryClient.fetchQuery({
        queryKey:workbenchQueryKeys.approvalCriterion(workItem.id,approval.id,task,ref),
        queryFn:()=>api.listApprovalArtifacts(workItem.id,approval.id,{taskId:task,acceptanceRef:ref}),
        staleTime:0,retry:false,
      });
      if(requestSerial.current!==serial||currentOrigin.current!==origin)return;
      const artifact=resolved[0];
      if(resolved.length!==1||artifact===undefined||artifact.workItemId!==workItem.id||
        artifact.gitCommit!==approval.baselineCommit||artifact.role!=="GOVERNANCE"||
        !artifacts.some(value=>value.id===artifact.id&&value.repositoryPath===artifact.repositoryPath&&
          value.sha256===artifact.sha256&&value.gitCommit===artifact.gitCommit&&value.role===artifact.role)){
        throw new TypeError("Exact signed criterion document membership is unresolved");
      }
      onOpenDocument(artifact.id,focusId);
    }catch{
      if(requestSerial.current===serial&&currentOrigin.current===origin)setCriterionFeedback("Exact signed criterion document is unavailable. Reinspect the signed material.");
    }finally{
      if(requestSerial.current===serial)setCriterionPending(null);
    }
  };
  const evidenceActions=(events:readonly RunEvent[],context="review")=>events.flatMap(event=>eventEvidence(event).map(ref=>{
    const id="qa-evidence:"+context+":"+event.id+":"+ref.relativePath;
    return {id:event.id+":"+ref.relativePath,label:ref.relativePath,detail:ref.mediaType,
      action:<WorkbenchAction label="View evidence" testId={id} onClick={()=>onOpenEvidence({kind:"EVIDENCE",runId:event.runId,relativePath:ref.relativePath},id)}/>};
  }));
  const memberEvidenceRows=(id:string,context:string)=>{
    const proof=memberProof(id);
    if(proof===undefined||!proofAvailable(id))return [];
    const resources=validationResources(id);
    return resources.map((resource,index)=>{
      const focusId="qa-member-validation:"+context+":"+id+":"+index;
      return {id:focusId,label:resources.length===1?"Current member validation":"Current member validation "+(index+1),
        action:<WorkbenchAction label="View evidence" testId={focusId} onClick={()=>onOpenEvidence({kind:"EVIDENCE",...resource},focusId)}/>};
    });
  };
  const findingDetails=(entry:ReturnType<typeof reportEntries>[number],inspect=true)=>{
    const retest=visibleHistory.findLast(value=>value.event.tag==="RETEST_FAILED"&&value.event.findingId===entry.id);
    const disposition=visibleHistory.findLast(value=>value.event.tag==="DISPOSITION"&&value.event.findingId===entry.id);
    // Use full admitted lineage to avoid attributing a later submission's
    // reviewer to an earlier round. Only submissions in the selected history
    // can supply an assessment; within them the latest actual reviewer wins.
    const submissions=visibleHistory.filter(value=>value.event.tag==="SUBMIT"&&value.event.findingIds.includes(entry.id));
    const assessed=input.runs.filter(run=>run.role==="REVIEWER"&&run.executionTaskId===entry.event.taskId&&run.workItemId===workItem.id)
      .flatMap(run=>{
        try{
          const submissionId=linkedSubmission(run,input.runs,input.runEvents,history);
          const submission=submissions.find(value=>value.id===submissionId);
          if(submission===undefined||submission.event.tag!=="SUBMIT")return [];
          return input.runEvents.flatMap(review=>{
            if(review.runId!==run.id||(review.event.tag!=="REVIEW_PASSED"&&review.event.tag!=="REVIEW_FAILED"))return [];
            const assessment=review.event.qaAssessments?.find(value=>value.findingId===entry.id);
            return assessment===undefined?[]:[{run,submission,review,assessment}];
          });
        }catch{return [];}
      }).sort((left,right)=>left.submission.sequence-right.submission.sequence||left.run.attempt-right.run.attempt||left.review.sequence-right.review.sequence).at(-1);
    const review=assessed?.review;
    const assessment=assessed?.assessment;
    // A completion outside the selected round establishes that its assessment
    // belongs to the successor, not to the original selected membership.
    const completed=assessed===undefined?undefined:history.findLast(value=>value.event.tag==="REVIEW_COMPLETED"&&value.event.submissionId===assessed.submission.id);
    const completedCandidateId=completed?.event.tag==="REVIEW_COMPLETED"?completed.event.candidateEventId:null;
    const currentAssessment=assessed!==undefined&&(completedCandidateId!==null
      ?completedCandidateId===memberFor(entry.event.taskId)?.id&&input.runEvents.some(value=>value.id===completedCandidateId&&value.runId===assessed.run.id)
      :assessed.submission.event.tag==="SUBMIT"&&assessed.submission.event.candidateHash===round?.event.candidateHash);
    return <>
      <WorkbenchFacts items={[
        {id:"expected",label:"Expected behavior",value:entry.event.expected},
        {id:"observed",label:"Observed behavior",value:entry.event.observed},
        {id:"reproduction",label:"Reproduction",value:entry.event.reproduction},
        {id:"impact",label:"Impact",value:entry.event.impact},
        {id:"criteria",label:"Linked criteria",value:entry.event.acceptanceRefs.join(", ")||"Not classified"},
        {id:"assessment",label:assessment===undefined||currentAssessment?"Independent assessment":"Historical assessment",
          value:assessment===undefined?"No finding-specific assessment recorded.":assessment.verdict==="SATISFIED"?"Satisfied":assessment.verdict==="NOT_REPRODUCED"?"Not reproduced":assessment.verdict==="UPSTREAM"?"Upstream authority":"Repair required"},
        ...(assessment===undefined?[]:[{id:"assessment-rationale",label:"Assessment rationale",value:assessment.rationale}]),
        ...(retest?.event.tag==="RETEST_FAILED"?[{id:"retest-observed",label:"Retest observation",value:retest.event.observed},{id:"retest-rationale",label:"Retest rationale",value:retest.event.rationale}]:[]),
        ...(disposition?.event.tag==="DISPOSITION"?[{id:"disposition",label:["RESOLVED","WITHDRAWN"].some(value=>value===dispositions.get(entry.id))?"Human disposition":"Prior human disposition",value:(disposition.event.outcome==="RESOLVED"?"Resolved":"Withdrawn")+" · "+disposition.actor+" · "+new Date(disposition.occurredAt).toLocaleString()},{id:"disposition-rationale",label:"Disposition rationale",value:disposition.event.rationale}]:[]),
      ]}/>
      {(()=>{const task=tasks.find(value=>value.id===entry.event.taskId);return task===undefined?null:criterionRows(task,entry.event.acceptanceRefs,inspect?"finding":"form-finding");})()}
      <WorkbenchResourceList items={evidenceActions(input.runEvents.filter(event=>entry.event.evidence.includes(event.id)||(retest?.event.tag==="RETEST_FAILED"&&retest.event.evidence.includes(event.id))),inspect?"finding":"form-finding")}/>
      {inspect&&disposition?.event.tag==="DISPOSITION"&&disposition.event.followupWorkItemId!==null?
        <WorkbenchResourceList items={[{id:"follow-up",label:"Follow-up WorkItem",detail:selectedFollowup?.title??"Follow-up WorkItem unavailable",
          action:selectedFollowup===null?undefined:<WorkbenchAction label="Open follow-up WorkItem" onClick={()=>onOpenWorkItem(selectedFollowup.id)}/>} ]}/>:null}
      {assessment!==undefined&&review!==undefined?<WorkbenchResourceList items={assessment.evidence.map(ref=>{
        const id="qa-assessment:"+(inspect?"finding":"form-finding")+":"+review.id+":"+ref.relativePath;
        return {id:review.id+":"+ref.relativePath,label:"Independent assessment evidence",action:<WorkbenchAction label="View evidence" testId={id} onClick={()=>onOpenEvidence({kind:"EVIDENCE",runId:review.runId,relativePath:ref.relativePath},id)}/>};
      })}/>:null}
    </>;
  };
  const verdict:WorkbenchReviewProps["verdict"]=(()=>{
    if(historyPending)return {label:"Loading current review",tone:"info",description:"Please wait."};
    if(historyError!=null||feedback!==null&&form===null)return {label:"Review could not be updated",tone:"danger",description:"Reinspect current evidence."};
    if(!current)return {label:visibleHistory.some(entry=>entry.event.tag==="ACCEPT")?"Accepted candidate":round?.id===latest?.id&&approval?.id===input.approval?.id&&workItem.stage==="EXECUTION"?"Correction in progress":"Historical review",tone:"neutral",currentness:"Read-only"};
    if (decision.tag === "NONE" && input.diagnostic !== null)
      return {label:"Review admission blocked",tone:"danger",description:input.diagnostic.message};
    switch(decision.tag){
      case "ACCEPT":return {label:"Verified candidate",tone:"success",description:"Awaiting human review."};
      case "SUBMIT_FINDINGS":return {label:"Findings open",tone:"warning",description:"Action required."};
      case "RETEST":return {label:"Ready for retest",tone:"warning",description:"Action required."};
      case "QUEUED":return {label:"Correction queued",tone:"info",description:`Independent review is queued for submission ${decision.submissionId}.`};
      case "REANALYSE_NO_OP":return {label:"No-change task challenged",tone:"warning",description:"Return to planning."};
      case "REANALYSE_PROOF_UNAVAILABLE":return {label:"Candidate proof unavailable",tone:"danger",description:input.diagnostic?.message??"Exact candidate proof is unavailable; return to planning."};
      case "RECONCILE_SOURCE":case "RECONCILE_AUTHORITY":return {label:"Authority changed",tone:"warning",description:"Reconciliation required."};
      default:return {label:observationError?"Candidate proof unavailable":"Loading current review",tone:observationError?"danger":"info",description:"No decision is admitted until current proof is available."};
    }
  })();
  const findingStateLabel=(id:CandidateReviewEvent["id"]):string=>{
    switch(dispositions.get(id)){
      case "QUEUED":return "Correction queued";
      case "CORRECTION_IN_PROGRESS":return "Correction in progress";
      case "RESOLVED":return "Resolved";
      case "WITHDRAWN":return "Withdrawn";
      case "RETEST_REQUIRED":return "Retest required";
      case "RETEST_FAILED":return "Retest failed";
      case "OPEN":return "Open";
      default:return "Finding state unavailable";
    }
  };
  const primaryAction=()=>{
    if((historyPending||historyError!=null)&&input.current&&material.approvalId===undefined)return null;
    if(!current)return <WorkbenchAction label={workItem.stage==="COMPLETE"?"View final result":workItem.stage==="AWAITING_ACCEPTANCE"?"Return to current review":"Return to current step"} tone="primary" onClick={onReturnCurrent}/>;
    if(historyPending||historyError!=null)return null;
    switch(decision.tag){
      case "ACCEPT":return <WorkbenchAction label="Accept candidate" tone="primary" onClick={()=>open("ACCEPT")}/>;
      case "SUBMIT_FINDINGS":return <WorkbenchAction label="Submit findings" tone="primary" onClick={()=>open("SUBMIT")}/>;
      case "RETEST":return <WorkbenchAction label="Record retest" tone="primary" onClick={()=>open("RETEST")}/>;
      case "REANALYSE_NO_OP":case "REANALYSE_PROOF_UNAVAILABLE":return <WorkbenchAction label="Return to planning" tone="primary" onClick={()=>open("RETURN")}/>;
      case "RECONCILE_SOURCE":case "RECONCILE_AUTHORITY":return <WorkbenchAction label="Reconcile authority" tone="primary" onClick={()=>approval!==null&&setConfirmRecovery({decision,approvalId:approval.id,sequence})}/>;
      default:return null;
    }
  };
  const field=(label:string,value:string,set:(value:string)=>void)=><TextInput label={label} value={value} onChange={set} isRequired width="100%"/>;
  const choice=(label:string,value:string,set:(value:string)=>void,options:readonly {value:string;label:string}[])=><Selector label={label} value={value} onChange={set} options={[...options]} isRequired width="100%"/>;
  const affirmation=(label:string)=><RadioList label={label} value={confirmed} onChange={setConfirmed} isRequired><RadioListItem value="yes" label="I confirm"/></RadioList>;
  // A draft's selected identity is observational during a proof refresh or
  // rejected command. Retain its exact signed label, never its mutation grant.
  // Other options still derive solely from current admission, and valid/stable
  // continue to control submission. Never bind a draft to a different round.
  const sameFormSelection=form!==null&&form.approvalId===approval?.id&&form.roundId===round?.id&&form.sequence===sequence;
  const taskOptions=tasks.filter(task=>
    (sameFormSelection&&task.id===taskId)||
    (form?.action==="REPORT"?actionAllowed("REPORT",task.id):eligibleReports.some(entry=>entry.event.taskId===task.id))
  ).map(task=>({value:task.id,label:task.objective+" · "+memberMeaning(task.id)}));
  const formReports=reports.filter(entry=>eligibleReports.some(eligible=>eligible.id===entry.id)||
    (sameFormSelection&&entry.event.taskId===taskId&&findingIds.includes(entry.id)));
  const resetSelectionDraft=(task:string,findings:string[])=>{
    requestSerial.current+=1;setCriterionPending(null);
    setTaskId(task);setFindingIds(findings);setCriteria([]);setEvidenceIds([]);
    setActor("");setExpected("");setObserved("");setReproduction("");setImpact("");setRationale("");
    setOutcome("");setConfirmed("");setFollowup("");setFeedback(null);setCriterionFeedback(null);
  };
  const changeTask=(value:string)=>{
    if(pending||value===taskId)return;
    if(formDirty)setDiscard({taskId:value});else resetSelectionDraft(value,[]);
  };
  const changeFinding=(value:string)=>{
    if(pending||value===findingIds[0])return;
    if(formDirty)setDiscard({findingId:value});else resetSelectionDraft("",[value]);
  };
  const closeForm=()=>{if(!pending&&discard===null){if(formDirty)setDiscard("CLOSE");else setForm(null);}};
  const formBody=form===null?null:copyPath!==null?<WorkbenchFacts items={[{id:"copy",label:"Local checkout path",value:copyPath}]}/>:<>
    {form.action==="REPORT"||form.action==="SUBMIT"?choice("Task",taskId,changeTask,taskOptions):null}
    {form.action==="REPORT"?<>
      <MultiSelector label="Acceptance criteria" options={[...(chosenTask?.acceptanceRefs??[])]} value={criteria} onChange={setCriteria} width="100%"/>
      {chosenTask===undefined?null:criterionRows(chosenTask,chosenTask.acceptanceRefs,"form-report")}
      {field("Expected behavior",expected,setExpected)}{field("Observed behavior",observed,setObserved)}
      {field("Reproduction",reproduction,setReproduction)}{field("Impact",impact,setImpact)}
      <MultiSelector label="Supporting evidence" options={evidenceOptions(taskId)} value={evidenceIds} onChange={setEvidenceIds} width="100%"/>
      <WorkbenchResourceList items={evidenceActions(input.runEvents.filter(event=>evidenceIds.includes(event.id)),"form-report")}/>
    </>:null}
    {form.action==="SUBMIT"?<>
      <MultiSelector label="Findings" options={formReports.filter(entry=>entry.event.taskId===taskId).map(entry=>({value:entry.id,label:entry.event.observed}))} value={findingIds} onChange={setFindingIds} width="100%"/>
      <WorkbenchResourceList label="Selected findings" items={formReports.filter(entry=>entry.event.taskId===taskId&&findingIds.includes(entry.id)).map(entry=>({id:entry.id,label:entry.event.observed}))}/>
      <p>Independent review and any required correction will be queued against this exact member. Other findings remain open.</p>
    </>:null}
    {form.action==="RETEST"?<>
      {choice("Finding",findingIds[0]??"",changeFinding,reports.filter(entry=>findingAllowed("RETEST",entry.id)||(sameFormSelection&&findingIds.includes(entry.id))).map(entry=>({value:entry.id,label:entry.event.observed})))}
      {chosenReport?<>{findingDetails(chosenReport,false)}
        <WorkbenchFacts items={[
          {id:"current-member",label:"Current member proof",value:memberMeaning(chosenReport.event.taskId)},
        ]}/>
        <WorkbenchResourceList items={memberEvidenceRows(chosenReport.event.taskId,"retest")}/>
      </>:null}
      <RadioList label="Retest outcome" value={outcome} onChange={setOutcome} isRequired><RadioListItem value="RESOLVED" label="Correction confirmed"/><RadioListItem value="FAILED" label="Defect still present"/></RadioList>
      {outcome==="FAILED"?field("Observed behavior",observed,setObserved):null}
    </>:null}
    {form.action==="RETURN"?form.decision.tag==="REANALYSE_NO_OP"?
      <WorkbenchResourceList label="No-change findings requiring reanalysis" items={reports.filter(entry=>form.decision.tag==="REANALYSE_NO_OP"&&form.decision.findingIds.includes(entry.id)).map(entry=>({id:entry.id,label:entry.event.observed}))}/>:
      <p>The exact candidate proof is unavailable. Planning must be reconsidered before further implementation.</p>:null}
    {form.action==="RETEST"||form.action==="WITHDRAW"||form.action==="RETURN"?field("Rationale",rationale,setRationale):null}
    {form.action==="RETEST"&&outcome==="FAILED"?<MultiSelector label="Supporting evidence" options={evidenceOptions(chosenReport?.event.taskId??"")} value={evidenceIds} onChange={setEvidenceIds} width="100%"/>:null}
    {form.action==="WITHDRAW"&&chosenReport?findingDetails(chosenReport,false):null}
    {form.action==="WITHDRAW"?<>{affirmation("This is not a known unmet signed obligation")}<Selector label="Follow-up WorkItem" value={followup} onChange={setFollowup} options={[{value:"",label:"None"},...(followupsQuery.data??[]).filter(item=>item.projectId===workItem.projectId&&item.id!==workItem.id).map(item=>({value:item.id,label:item.title}))]} width="100%"/></>:null}
    {form.action==="ACCEPT"?<><WorkbenchResourceList items={tasks.map(task=>({id:task.id,label:task.objective,detail:memberMeaning(task.id)}))}/>{affirmation("No known unmet signed obligations")}</>:null}
    {form.action==="COPY"?<>
      {chosenTask===undefined?null:<WorkbenchFacts items={[{id:"member",label:"Candidate",value:chosenTask.objective}]}/>}
      <p>Prepare an isolated local copy of the selected candidate. No execution, delivery or overwrite is performed.</p>
    </>:field("Your name",actor,setActor)}
  </>;
  if(!active)return null;
  const acceptanceRefreshFailures=Math.max(refreshFailures,retainedRefreshFailureCount(artifactsQuery));
  return <>
    {criterionFeedback!==null&&form===null?<WorkbenchNotice tone="danger" title={criterionFeedback}/>:null}
    {connectivityNoticeRequired(acceptanceRefreshFailures)?(
      <div data-testid="acceptance-connectivity-notice">
        <WorkbenchNotice tone="warning" title="Acceptance observation is being retried"
          description="The last coherent candidate, review history and form remain available. Actions needing current proof stay disabled." />
      </div>
    ):null}
    <WorkbenchReview title="Acceptance" description="Review the exact verified candidate before human acceptance." verdict={verdict} sections={[
      {id:"criteria",title:"Acceptance criteria",content:<>{tasks.map(task=><WorkbenchResourceList key={task.id} label={task.objective}
        items={task.acceptanceRefs.map(ref=>{
          const id="criterion:overview:"+task.id+":"+ref;
          const proofId=id+":member-proof";
          return {id:ref,label:ref,detail:proofConfirmed(task.id)?current?"Member proof available":"Historical member proof":proofAvailable(task.id)?"Recorded member proof":"Member proof unavailable",
            action:<><WorkbenchAction label="Open criterion" testId={id} loading={criterionPending===id} disabled={criterionPending!==null||approval===null}
              onClick={()=>{void openCriterion(task.id,ref,id);}}/>
              {proofAvailable(task.id)?<WorkbenchAction label="View evidence" testId={proofId} onClick={()=>inspectValidation(task.id,proofId)}/>:null}</>};
        })}
        empty={<p>No signed criterion references.</p>}/>)}</>},
      {id:"candidate",title:"Candidate and evidence",content:<>
        {observationError?<WorkbenchNotice tone="warning" title="Exact member evidence unavailable"/>:null}
        {tasks.map(task=>{
          const proof=memberProof(task.id);
          const state=proof?.state;
          const changesId="qa-changes:"+task.id;
          const validationId="qa-validation:"+task.id;
          return <WorkbenchResourceList key={task.id} items={[
            {id:task.id,label:task.objective,detail:memberMeaning(task.id),
              action:actionAllowed("REPORT",task.id)?<WorkbenchAction label="Report finding for task" onClick={()=>open("REPORT",task.id)}/>:undefined},
            ...(state?.event.tag==="CANDIDATE_STATE_RECORDED"&&proofAvailable(task.id)?[{id:changesId,label:"Changes",
              action:<WorkbenchAction label="Inspect changes" testId={changesId}
                onClick={()=>{if(state.event.tag==="CANDIDATE_STATE_RECORDED")onOpenEvidence({kind:"EVIDENCE",runId:state.runId,relativePath:state.event.patch.relativePath},changesId);}}/>}]:[]),
            ...(proof!==undefined&&proofAvailable(task.id)?[{id:validationId,label:proof.member.event.tag==="TASK_ALREADY_SATISFIED"?"No-change proof":"Independent validation",
              action:<WorkbenchAction label="View validation" testId={validationId} onClick={()=>inspectValidation(task.id,validationId)}/>}]:[]),
            ...(actionAllowed("PREPARE_TEST_COPY",task.id)?[{id:"qa-copy:"+task.id,label:"Manual test copy",
              action:<WorkbenchAction label="Prepare test copy" onClick={()=>open("COPY",task.id)}/>}]:[])
          ]}/>;
        })}
        <WorkbenchResourceList items={artifacts.map(artifact=>({id:artifact.id,label:lifecycleArtifactLabel(artifact.role),detail:"Read-only signed material",
          action:<WorkbenchAction label="Open document" testId={"qa-document:"+artifact.id} onClick={()=>onOpenDocument(artifact.id,"qa-document:"+artifact.id)}/> }))}/>
      </>},
      {id:"findings",title:"QA findings",content:<>{report===undefined?<>{tasks.map(task=><WorkbenchResourceList key={task.id} label={task.objective} items={reports.filter(entry=>entry.event.taskId===task.id).map(entry=>({id:entry.id,label:entry.event.observed,detail:task.objective,
        meta:<WorkbenchStatus tone="neutral" label={findingStateLabel(entry.id)}/>,
        action:<WorkbenchAction label="Inspect finding" testId={"qa-finding:"+entry.id} onClick={()=>setSelectedFinding(entry.id)}/> }))}/>)}{reports.length===0?<p>No findings reported.</p>:null}</>:<>
        <WorkbenchAction label="Back to findings" onClick={()=>setSelectedFinding(null)}/>
        {findingDetails(report)}
        {findingAllowed("RETEST",report.id)?<WorkbenchAction label="Record retest" onClick={()=>open("RETEST","",report.id)}/>:null}
        {findingAllowed("WITHDRAW",report.id)?<WorkbenchAction label="Withdraw finding" onClick={()=>open("WITHDRAW","",report.id)}/>:null}
      </>}
      {tasks.some(task=>actionAllowed("REPORT",task.id))?<WorkbenchAction label="Report finding" onClick={()=>open("REPORT")}/>:null}</>},
      {id:"history",title:"Review history",content:<><WorkbenchResourceList items={approvals.flatMap(value=>roundEntries(histories.filter(entry=>entry.approvalId===value.id)).map((entry,index)=>({id:entry.id,label:"Review round "+(index+1),detail:new Date(entry.occurredAt).toLocaleString(),action:<WorkbenchAction label="Inspect round" onClick={()=>{onSelectMaterial({kind:"ACCEPTANCE_REVIEW",approvalId:value.id,roundId:entry.id});}}/>})))} empty={<p>No correction rounds yet.</p>}/>
        <WorkbenchResourceList items={visibleHistory.flatMap(entry=>{
          const event=entry.event;
          if(event.tag!=="REVIEW_STARTED")return [];
          const run=input.runs.find(value=>value.id===event.runId);
          if(run?.executionTaskId==null)return [];
          return [{id:entry.id,label:"Independent correction review",detail:new Date(entry.occurredAt).toLocaleString(),action:<WorkbenchAction label="View correction" testId={"qa-correction:"+entry.id} onClick={()=>onOpenAttempt(run.executionTaskId!,run.id,"qa-correction:"+entry.id)}/> }];
        })}/></>}
    ]} decisions={primaryAction()}/>
    <WorkbenchTaskPanel open={form!==null&&discard===null} title={form===null?"Acceptance":formTitles[form.action]} onOpenChange={next=>{if(!next)closeForm();}}
      body={formBody} feedback={feedback!==null||criterionFeedback!==null?<WorkbenchNotice tone="danger" title={feedback??criterionFeedback??""}/>:evidencePreflight?.key===evidencePreflightKey&&evidencePreflight.reason!==null?<WorkbenchNotice tone="warning" title="Selected evidence is unavailable" description={evidencePreflight.reason}/>:form!==null&&!stable&&copyPath===null?<WorkbenchNotice tone="warning" title="Review identity must remain current."/>:undefined}
      footer={<><WorkbenchAction label={copyPath!==null?"Close":"Cancel"} disabled={pending} onClick={closeForm}/>{copyPath===null&&form!==null?<WorkbenchAction label={formTitles[form.action]} tone="primary" type="submit" disabled={!valid} loading={pending}/>:null}</>}
      onSubmit={event=>{event.preventDefault();void submit();}}/>
    <WorkbenchConfirmation kind="destructive" open={discard!==null} title="Discard unsaved review form?"
      description={discard!==null&&discard!=="CLOSE"&&"findingId" in discard?"Changing the selected finding will discard its unsaved retest entries.":"Changing the selected task or closing the form will discard its unsaved entries."}
      confirmLabel="Discard unsaved changes" pending={false} onOpenChange={next=>{if(!next)setDiscard(null);}}
      onConfirm={()=>{if(discard==="CLOSE")setForm(null);else if(discard!==null){if("findingId" in discard)resetSelectionDraft("",[discard.findingId]);else resetSelectionDraft(discard.taskId,[]);}setDiscard(null);}}/>
    <WorkbenchConfirmation kind="safety" open={confirmRecovery!==null} title="Reconcile authority"
      description={confirmRecovery?.decision.tag==="RECONCILE_AUTHORITY"?"Return to the exact stale authority owner.":"Return to Research to reconcile source authority."}
      confirmLabel="Reconcile authority" pending={pending} onConfirm={recover} onOpenChange={next=>{if(!next&&!pending)setConfirmRecovery(null);}}/>
  </>;
};
