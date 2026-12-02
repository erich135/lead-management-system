import assert from "node:assert/strict";
import {
  compareJobNumbers,
  DEFAULT_PARTS_READY_TAB,
  EMPTY_PARTS_READY_FILTERS,
  filterAndSortPartsReady,
  selectPartsReadyRows,
  type PartsReadyFilters,
  type PartsReadyQueueItem,
  type PartsReadyQueueTab,
} from "./partsReadyQueue.ts";

const items: PartsReadyQueueItem[] = [
  {
    job: {
      _id: "job-b",
      jobNumber: "J10",
      createdAt: "2026-10-01T00:00:00.000Z",
      customer: { name: "Quantum Foods" },
      branch: { _id: "branch-ct", name: "Cape Town" },
    },
    assignments: [
      { _id: "a1", status: "assigned", technician: { _id: "tech-1", name: "Abel" } },
      { _id: "a2", status: "started", technician: { _id: "tech-2", name: "Nico" } },
    ],
  },
  {
    job: {
      _id: "job-a",
      jobNumber: "J2",
      createdAt: "2026-10-03T00:00:00.000Z",
      customer: { name: "Acme Plant" },
      branch: { _id: "branch-jhb", name: "Johannesburg" },
    },
    assignments: [
      { _id: "a3", status: "submitted", technician: { _id: "tech-1", name: "Abel" }, submission: { submittedAt: "2026-10-04" } },
    ],
  },
  {
    job: {
      _id: "job-c",
      jobNumber: "M4",
      createdAt: "2026-09-01T00:00:00.000Z",
      cashCustomer: "Cash Site",
      branch: { _id: "branch-ct", name: "Cape Town" },
    },
    assignments: [],
  },
];

assert.deepEqual(
  ["J10", "J2", "M4"].sort(compareJobNumbers),
  ["J2", "J10", "M4"],
);

const byTech = filterAndSortPartsReady(items, {
  search: "",
  branchId: "",
  technicianId: "tech-1",
  status: "all",
  sortField: "jobNumber",
  sortDirection: "asc",
});
assert.deepEqual(byTech.map((item) => item.job.jobNumber), ["J2", "J10"]);
assert.equal(byTech[1].assignments?.length, 2);

const unassigned = filterAndSortPartsReady(items, {
  search: "cash",
  branchId: "branch-ct",
  technicianId: "unassigned",
  status: "unassigned",
  sortField: "customer",
  sortDirection: "asc",
});
assert.deepEqual(unassigned.map((item) => item.job.jobNumber), ["M4"]);

const startedInCapeTown = filterAndSortPartsReady(items, {
  search: "quantum",
  branchId: "branch-ct",
  technicianId: "tech-2",
  status: "started",
  sortField: "dateAdded",
  sortDirection: "desc",
});
assert.deepEqual(startedInCapeTown.map((item) => item.job.jobNumber), ["J10"]);
assert.equal(startedInCapeTown[0].assignments?.length, 2);

const wrongPair = filterAndSortPartsReady(items, {
  search: "",
  branchId: "",
  technicianId: "tech-1",
  status: "started",
  sortField: "jobNumber",
  sortDirection: "asc",
});
assert.deepEqual(wrongPair.map((item) => item.job.jobNumber), []);

const mixed: PartsReadyQueueItem[] = [
  {
    job: {
      _id: "job-mixed",
      jobNumber: "J15",
      createdAt: "2026-10-05T00:00:00.000Z",
      customer: { name: "Quantum Foods" },
      branch: { _id: "branch-ct", name: "Cape Town" },
    },
    assignments: [
      { _id: "open-1", status: "assigned", technician: { _id: "tech-1", name: "Abel" } },
      { _id: "open-2", status: "started", technician: { _id: "tech-2", name: "Nico" } },
      {
        _id: "done-1",
        status: "submitted",
        technician: { _id: "tech-1", name: "Abel" },
        submission: { submittedAt: "2026-10-06" },
      },
    ],
  },
  {
    job: {
      _id: "job-open",
      jobNumber: "J3",
      createdAt: "2026-10-02T00:00:00.000Z",
      customer: { name: "Acme Plant" },
      branch: { _id: "branch-jhb", name: "Johannesburg" },
    },
    assignments: [],
  },
  {
    job: {
      _id: "job-done",
      jobNumber: "J8",
      createdAt: "2026-10-04T00:00:00.000Z",
      customer: { name: "Harbour Mill" },
      branch: { _id: "branch-ct", name: "Cape Town" },
    },
    assignments: [
      {
        _id: "done-2",
        status: "started",
        technician: { _id: "tech-2", name: "Nico" },
        submission: { submittedAt: "2026-10-07" },
      },
    ],
  },
];

function rowIds(items: PartsReadyQueueItem[], tab: PartsReadyQueueTab, filters: Partial<PartsReadyFilters> = {}) {
  const visible = filterAndSortPartsReady(items, {
    search: "",
    branchId: "",
    technicianId: "",
    status: "all",
    sortField: "jobNumber",
    sortDirection: "asc",
    ...filters,
  });
  return selectPartsReadyRows(visible, tab).map((row) => ({
    jobNumber: row.item.job.jobNumber,
    assignmentId: row.assignment?._id ?? "unassigned",
    submittedAt: row.assignment?.submission?.submittedAt,
  }));
}

assert.equal(DEFAULT_PARTS_READY_TAB, "outstanding");

assert.deepEqual(rowIds(mixed, "outstanding"), [
  { jobNumber: "J3", assignmentId: "unassigned", submittedAt: undefined },
  { jobNumber: "J15", assignmentId: "open-1", submittedAt: undefined },
  { jobNumber: "J15", assignmentId: "open-2", submittedAt: undefined },
]);

assert.deepEqual(rowIds(mixed, "submitted"), [
  { jobNumber: "J8", assignmentId: "done-2", submittedAt: "2026-10-07" },
  { jobNumber: "J15", assignmentId: "done-1", submittedAt: "2026-10-06" },
]);

assert.deepEqual(rowIds(mixed, "outstanding", { search: "quantum", branchId: "branch-ct" }), [
  { jobNumber: "J15", assignmentId: "open-1", submittedAt: undefined },
  { jobNumber: "J15", assignmentId: "open-2", submittedAt: undefined },
]);

assert.deepEqual(rowIds(mixed, "submitted", { search: "quantum", technicianId: "tech-1" }), [
  { jobNumber: "J15", assignmentId: "done-1", submittedAt: "2026-10-06" },
]);

assert.deepEqual(
  rowIds(mixed, "submitted", { branchId: "branch-ct", sortField: "dateAdded", sortDirection: "desc" })
    .map((row) => row.jobNumber),
  ["J15", "J8"],
);

console.log("parts ready queue checks passed");

// Stage 3: a persisted submission link means received, not necessarily completed.
const pending: PartsReadyQueueItem = {job:{_id:'stage3-job',jobNumber:'SYNTHETIC-3',customer:{name:'Recovery'},branch:'jhb'},assignments:[{_id:'photo-gated',status:'started',completionState:'pending_photos',technician:{_id:'synthetic-tech'},submission:{submittedAt:'2026-12-01T09:00:00Z'}}]};
for (let replay = 0; replay < 3; replay++) {
  assert.equal(selectPartsReadyRows([pending], 'outstanding').length, 1, 'interrupted/replayed pending receipt remains outstanding');
  assert.equal(selectPartsReadyRows([pending], 'submitted').length, 0);
  assert.equal(filterAndSortPartsReady([pending], {...EMPTY_PARTS_READY_FILTERS,status:'started',search:'recovery',branchId:'jhb',technicianId:'synthetic-tech'}).length, 1);
  assert.equal(filterAndSortPartsReady([pending], {...EMPTY_PARTS_READY_FILTERS,status:'submitted'}).length, 0);
}
const completed: PartsReadyQueueItem = {...pending,assignments:pending.assignments!.map(a=>({...a,status:'submitted',completionState:'completed'}))};
for (let replay = 0; replay < 3; replay++) {
  assert.equal(selectPartsReadyRows([completed], 'outstanding').length, 0);
  assert.equal(selectPartsReadyRows([completed], 'submitted').length, 1, 'recovered/final receipt and replays never duplicate tabs');
  assert.equal(filterAndSortPartsReady([completed], {...EMPTY_PARTS_READY_FILTERS,status:'submitted'}).length, 1);
}
const legacyAndAssessment: PartsReadyQueueItem = {...pending,assignments:[{_id:'legacy',status:'submitted',submission:{submittedAt:'2025-01-01'}},{_id:'assessment',status:'submitted',submission:{submittedAt:'2026-12-01'}}]};
assert.equal(selectPartsReadyRows([legacyAndAssessment], 'submitted').length,2);
assert.equal(selectPartsReadyRows([legacyAndAssessment], 'outstanding').length,0);
assert.equal(selectPartsReadyRows([pending,legacyAndAssessment], 'outstanding').length+selectPartsReadyRows([pending,legacyAndAssessment], 'submitted').length,3);
console.log('Stage 3 queue: pending=1/0, recovered=0/1, repeated statuses, legacy/Assessment and search/filter/count invariants passed');
