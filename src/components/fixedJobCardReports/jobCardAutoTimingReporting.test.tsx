import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FixedJobCardPrintView } from '../FixedJobCardPrintView';
import { JobCardWorkEvents } from './JobCardWorkEvents';
import type { JobCardTimingSummary } from '../../lib/api';

const SIG_IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS1cAAAAASUVORK5CYII=';

const sections = [
  {
    id: 'rsr_signatures',
    title: 'Sign-off',
    type: 'signatures',
    fields: [
      { id: 'tech_name', label: 'Technician', type: 'text' },
      { id: 'tech_signature', label: 'Technician signature', type: 'signature' },
      { id: 'tech_date', label: 'Date', type: 'date' },
      { id: 'cust_name', label: 'Customer', type: 'text' },
      { id: 'cust_signature', label: 'Customer signature', type: 'signature' },
      { id: 'cust_date', label: 'Customer date', type: 'date' },
      { id: 'super_signature', label: 'Supervisor', type: 'signature' },
      { id: 'super_date', label: 'Supervisor date', type: 'date' },
    ],
  },
];

const values = [
  { fieldId: 'tech_name', type: 'text', value: 'Donald Maphotoma' },
  { fieldId: 'tech_signature', type: 'signature', value: 'Signed', signatureData: SIG_IMAGE },
  { fieldId: 'cust_name', type: 'text', value: 'Site Manager' },
  { fieldId: 'cust_signature', type: 'signature', value: 'Signed', signatureData: SIG_IMAGE },
];

const automaticSummary: JobCardTimingSummary = {
  mode: 'automatic',
  commenced: {
    status: 'recorded',
    actorName: 'Donald Maphotoma',
    deviceTime: '2026-12-31T08:00:00.000Z',
    serverReceivedAt: '2026-12-31T09:10:00.000Z',
    location: { lat: -26.2041, lng: 28.0473, accuracy: 12 },
  },
  technicianSigned: {
    status: 'recorded',
    actorName: 'Donald Maphotoma',
    deviceTime: '2026-12-31T08:30:00.000Z',
    serverReceivedAt: '2026-12-31T09:10:01.000Z',
    location: { lat: -26.2041, lng: 28.0473, accuracy: 10 },
    signatureFieldId: 'tech_signature',
    signatureEvidenceRef: 'sig-sha256-tech1',
  },
  customerSigned: {
    status: 'recorded',
    actorName: 'Donald Maphotoma',
    deviceTime: '2026-12-31T08:42:00.000Z',
    serverReceivedAt: '2026-12-31T09:10:02.000Z',
    location: { lat: -26.2042, lng: 28.0474, accuracy: 15 },
    signatureFieldId: 'cust_signature',
    signatureEvidenceRef: 'sig-sha256-cust1',
  },
  supervisorSigned: {
    status: 'not_signed',
    note: 'Optional signature not captured',
  },
  signaturesByFieldId: {
    tech_signature: {
      status: 'recorded',
      actorName: 'Donald Maphotoma',
      deviceTime: '2026-12-31T08:30:00.000Z',
      serverReceivedAt: '2026-12-31T09:10:01.000Z',
      signatureFieldId: 'tech_signature',
      signatureEvidenceRef: 'sig-sha256-tech1',
    },
    cust_signature: {
      status: 'recorded',
      actorName: 'Donald Maphotoma',
      deviceTime: '2026-12-31T08:42:00.000Z',
      serverReceivedAt: '2026-12-31T09:10:02.000Z',
      signatureFieldId: 'cust_signature',
      signatureEvidenceRef: 'sig-sha256-cust1',
    },
  },
  completed: {
    status: 'recorded',
    actorName: 'Donald Maphotoma',
    deviceTime: '2026-12-31T08:45:00.000Z',
    serverReceivedAt: '2026-12-31T09:10:03.000Z',
    location: { lat: -26.2042, lng: 28.0474, accuracy: 15 },
    note: 'Effective completion (final of 2 valid completions after mandatory-field edits; earlier transitions preserved).',
  },
  submitted: {
    status: 'recorded',
    actorName: 'Donald Maphotoma',
    deviceTime: '2026-12-31T08:50:00.000Z',
    serverReceivedAt: '2026-12-31T09:10:05.000Z',
    location: { lat: -26.2045, lng: 28.0475, accuracy: 8 },
  },
  serverAccepted: {
    status: 'recorded',
    serverReceivedAt: '2026-12-31T09:10:05.000Z',
  },
  recordedElapsed: {
    status: 'available',
    durationMs: 45 * 60 * 1000,
    label: '45m 0s',
    disclaimer:
      'Recorded elapsed time between first input and form completion; not independently verified physical labour or billable hours.',
  },
  completionTransitions: [
    { eventId: 'c1', action: 'completed', sequence: 3, deviceTime: '2026-12-31T08:25:00.000Z', serverReceivedAt: '2026-12-31T09:10:00.000Z', effective: false },
    { eventId: 'i1', action: 'incomplete', sequence: 4, deviceTime: '2026-12-31T08:35:00.000Z', serverReceivedAt: '2026-12-31T09:10:01.000Z', effective: false },
    { eventId: 'c2', action: 'completed', sequence: 6, deviceTime: '2026-12-31T08:45:00.000Z', serverReceivedAt: '2026-12-31T09:10:03.000Z', effective: true },
  ],
  signatureAudit: [
    { eventId: 's1', action: 'signature_captured', signerCategory: 'technician', signatureFieldId: 'tech_signature', signatureEvidenceRef: 'sig-sha256-tech0', sequence: 2, deviceTime: '2026-12-31T08:20:00.000Z', serverReceivedAt: '2026-12-31T09:10:00.000Z', actorName: 'Donald Maphotoma', location: null, unavailableReason: 'Location was not available' },
    { eventId: 's2', action: 'signature_replaced', signerCategory: 'technician', signatureFieldId: 'tech_signature', signatureEvidenceRef: 'sig-sha256-tech1', previousSignatureEvidenceRef: 'sig-sha256-tech0', sequence: 5, deviceTime: '2026-12-31T08:30:00.000Z', serverReceivedAt: '2026-12-31T09:10:01.000Z', actorName: 'Donald Maphotoma', location: null, unavailableReason: 'Location was not available' },
  ],
  clockWarnings: [],
};

describe('Package 2: Automatic Job Card timing Office & PDF reporting', () => {
  for (const layoutKey of ['mechanical_checklist', 'repair_status_report', 'generic'] as const) {
    it(`${layoutKey}: renders independent signature timestamps, full work timing table, and revalidation/signature audit`, () => {
      const html = renderToStaticMarkup(
        <FixedJobCardPrintView
          submissionId="sub-auto-1"
          template={{ name: 'Test Job Card', layoutKey, sections }}
          fieldValues={values}
          submittedAt="2026-12-31T09:10:05.000Z"
          timingSummary={automaticSummary}
          onClose={() => undefined}
        />,
      );

      // Replaces legacy Finish Work approximation with independent signature capture times (SAST = UTC+2)
      expect(html).toContain('Technician signed (device time)');
      expect(html).toContain('31 Dec 2026, 10:30');
      expect(html).toContain('Customer signed (device time)');
      expect(html).toContain('31 Dec 2026, 10:42');
      expect(html).not.toContain('sign-off reference (Finish Work');

      // Displays all required events in South African time
      expect(html).toContain('Work Timing &amp; Submission Evidence');
      expect(html).toContain('Work commenced');
      expect(html).toContain('31 Dec 2026, 10:00');
      expect(html).toContain('Work completed');
      expect(html).toContain('31 Dec 2026, 10:45');
      expect(html).toContain('Report submitted');
      expect(html).toContain('31 Dec 2026, 10:50');
      expect(html).toContain('Server accepted submission');
      expect(html).toContain('31 Dec 2026, 11:10');
      expect(html).toContain('Donald Maphotoma');
      expect(html).toContain('https://www.google.com/maps/search/?api=1&amp;query=-26.2041,28.0473');

      // Recorded elapsed time with explicit non-labour disclaimer
      expect(html).toContain('45m 0s');
      expect(html).toContain('not independently verified physical labour or billable hours');

      // Audit histories preserved
      expect(html).toContain('Completion revalidation history');
      expect(html).toContain('Returned to incomplete');
      expect(html).toContain('Effective completion');
      expect(html).toContain('Signature audit history');
      expect(html).toContain('Signature replaced');
      expect(html).toContain('sig-sha256-tech1');
    });
  }

  it('clearly distinguishes Not applicable, Not signed, Unavailable, pre-OTA resumed, and clock warnings', () => {
    const edgeSummary: JobCardTimingSummary = {
      ...automaticSummary,
      commenced: {
        status: 'resumed',
        actorName: 'Donald Maphotoma',
        deviceTime: '2026-12-31T08:15:00.000Z',
        serverReceivedAt: '2026-12-31T09:00:00.000Z',
        unavailableReason: 'Location permission not granted',
        note: 'Draft already had saved answers before automatic timing update.',
      },
      customerSigned: { status: 'not_signed', note: 'Optional signature not captured' },
      completed: { status: 'not_applicable', note: 'Template has no mandatory completion fields' },
      recordedElapsed: {
        status: 'invalid_clock',
        durationMs: null,
        label: 'Invalid clock sequence',
        disclaimer: automaticSummary.recordedElapsed.disclaimer,
      },
      completionTransitions: [],
      signatureAudit: [],
      clockWarnings: ['Device clock moved backwards between recorded events; original timestamps preserved unmodified.'],
    };

    const html = renderToStaticMarkup(
      <JobCardWorkEvents timingSummary={edgeSummary} submittedAt="2026-12-31T09:00:00.000Z" />,
    );
    expect(html).toContain('Work resumed (pre-update draft)');
    expect(html).toContain('Location permission not granted');
    expect(html).toContain('Not signed');
    expect(html).toContain('Not applicable');
    expect(html).toContain('Invalid clock sequence');
    expect(html).toContain('Device clock moved backwards');
  });

  it('Finding 3 & 4: binds headline Report submitted time to accepted attempt, displays prior failed attempts in audit history, and omits unsigned customer timestamp in PDF', () => {
    const retryAndUnsignedSummary: JobCardTimingSummary = {
      ...automaticSummary,
      customerSigned: {
        status: 'not_signed',
        note: 'No signature present in accepted report despite earlier signature event (cleared before submission)',
      },
      signaturesByFieldId: {
        tech_signature: automaticSummary.signaturesByFieldId.tech_signature,
      },
      submitted: {
        status: 'recorded',
        actorName: 'Donald Maphotoma',
        deviceTime: '2026-12-31T09:06:00.000Z',
        serverReceivedAt: '2026-12-31T09:10:05.000Z',
      },
      submissionAttempts: [
        {
          eventId: 'sub-attempt-1',
          clientSubmissionId: 'failed-sub-0900',
          sequence: 7,
          deviceTime: '2026-12-31T09:00:00.000Z',
          serverReceivedAt: '2026-12-31T09:10:04.000Z',
          actorName: 'Donald Maphotoma',
          location: null,
          unavailableReason: 'GPS unavailable',
          accepted: false,
        },
        {
          eventId: 'sub-attempt-2',
          clientSubmissionId: 'accepted-sub-0906',
          sequence: 8,
          deviceTime: '2026-12-31T09:06:00.000Z',
          serverReceivedAt: '2026-12-31T09:10:05.000Z',
          actorName: 'Donald Maphotoma',
          location: { lat: -26.2045, lng: 28.0475, accuracy: 8 },
          unavailableReason: null,
          accepted: true,
        },
      ],
    };

    const valuesWithoutCustomerSig = [
      { fieldId: 'tech_name', type: 'text', value: 'Donald Maphotoma' },
      { fieldId: 'tech_signature', type: 'signature', value: 'Signed', signatureData: SIG_IMAGE },
      { fieldId: 'cust_name', type: 'text', value: 'Site Manager' },
    ];

    const html = renderToStaticMarkup(
      <FixedJobCardPrintView
        submissionId="sub-retry-1"
        template={{ name: 'Test Job Card', layoutKey: 'repair_status_report', sections }}
        fieldValues={valuesWithoutCustomerSig}
        submittedAt="2026-12-31T09:10:05.000Z"
        timingSummary={retryAndUnsignedSummary}
        onClose={() => undefined}
      />,
    );

    // Accepted submission timestamp (09:06 UTC -> 11:06 SAST) is shown; customer signed box displays Not signed (no fabricated timestamp)
    expect(html).toContain('31 Dec 2026, 11:06');
    expect(html).toContain('<div class="jcr-field-label">Customer signed (device time)</div><div class="jcr-field-value">Not signed</div>');
    // Prior attempt is preserved in Submission attempt audit history
    expect(html).toContain('Submission attempt audit history');
    expect(html).toContain('31 Dec 2026, 11:00');
    expect(html).toContain('Prior unsuccessful attempt (retained for audit)');
    expect(html).toContain('Accepted report submission');
  });
});
