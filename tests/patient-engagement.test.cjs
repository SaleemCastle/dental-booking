const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const compile = (file, mocks) => {
    const source = ts.transpileModule(
        fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8'),
        {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2020,
                ...(file.endsWith('.tsx') ? { jsx: ts.JsxEmit.React } : {}),
                esModuleInterop: true,
            },
        },
    ).outputText
    const module = { exports: {} }
    new Function('module', 'exports', 'require', source)(
        module,
        module.exports,
        id => mocks[id] ?? require(id),
    )
    return module.exports
}

const calls = []
const service = compile('services/communications.ts', {
    '../lib/api': {
        apiRequestWithSignal: async (config, signal) => {
            calls.push({ config, signal })
            const url = config.url
            if (url.endsWith('/communications'))
                return {
                    data: {
                        current_page: 1,
                        last_page: 1,
                        data: [
                            {
                                id: 9,
                                event: 'task.reminder',
                                task_id: 13,
                                deliveries: [
                                    {
                                        id: 21,
                                        channel: 'email',
                                        status: 'accepted',
                                        attempt_count: 1,
                                        accepted_at: '2026-12-01T10:00:00Z',
                                        failure_reason: null,
                                    },
                                ],
                            },
                        ],
                    },
                }
            if (url.endsWith('/communication-consents/current'))
                return {
                    data: {
                        consent: {
                            patient_id: Number(url.match(/patients\/(\d+)/)[1]),
                            allowed: false,
                            reason: 'consent_withdrawn',
                            status: 'withdrawn',
                            purpose: config.params.purpose,
                            scope: config.params.scope,
                            channel: config.params.channel,
                        },
                    },
                }
            throw new Error(`Unexpected route: ${url}`)
        },
    },
})

async function main() {
    const controller = new AbortController()
    const firstClinic = await service.getPatientCommunicationHistory(
        37,
        4,
        1,
        controller.signal,
    )
    const secondClinic = await service.getPatientCommunicationHistory(42, 4)
    assert.equal(firstClinic.events[0].task_id, 13)
    assert.equal(firstClinic.events[0].deliveries[0].status, 'accepted')
    assert.equal(secondClinic.events[0].task_id, 13)
    assert.equal(calls[0].config.headers['X-Tenant-Id'], 37)
    assert.equal(calls[1].config.headers['X-Tenant-Id'], 42)
    assert.equal(calls[0].config.url, '/api/patients/4/communications')
    assert.equal(calls[0].config.params.per_page, 15)
    assert.equal(calls[0].signal, controller.signal)

    await service.getAppointmentCommunicationHistory(37, 8)
    assert.equal(calls[2].config.url, '/api/appointments/8/communications')
    assert.equal(calls[2].config.headers['X-Tenant-Id'], 37)

    const consent = await service.getEngagementConsent(
        42,
        4,
        'clinical',
        'follow_up',
        'sms',
    )
    assert.equal(
        calls[3].config.url,
        '/api/patients/4/communication-consents/current',
    )
    assert.deepEqual(calls[3].config.params, {
        purpose: 'clinical',
        scope: 'follow_up',
        channel: 'sms',
    })
    assert.equal(calls[3].config.headers['X-Tenant-Id'], 42)
    assert.equal(consent.status, 'withdrawn')

    assert.match(service.deliveryLabels.pending, /Pending/)
    assert.match(service.deliveryLabels.accepted, /not confirmed/)
    assert.doesNotMatch(service.deliveryLabels.accepted, /delivered/i)
    for (const status of [
        'pending',
        'accepted',
        'delivered',
        'failed',
        'unknown',
        'suppressed',
    ])
        assert.ok(
            service.deliveryLabels[status],
            `Expected a clear ${status} delivery label`,
        )
    assert.equal(
        service.deliveryFailureLabels.notification_stale,
        'The reminder was more than 24 hours late.',
    )

    const permissions = compile('lib/permissions.ts', {
        '../Constants': compile('Constants/index.tsx', {}),
    })
    assert.equal(
        permissions.getMessagingPermissions({
            current_tenant_id: 42,
            roles: [{ slug: 'staff' }],
            permissions: ['messaging.preferences.manage'],
        }).consentManage,
        true,
    )
    assert.equal(
        permissions.getMessagingPermissions({
            current_tenant_id: 42,
            roles: [{ slug: 'staff' }],
            permissions: ['messaging.patient.send'],
        }).consentManage,
        false,
    )
    assert.equal(
        permissions.getMessagingPermissions({
            current_tenant_id: 42,
            roles: [{ slug: 'admin' }],
            permissions: ['messaging.preferences.manage'],
        }).consentManage,
        false,
    )

    let session = {
        currentTenant: { id: 37 },
        user: { permissions: ['patients.view', 'messaging.history_view'] },
    }
    const historyKeys = []
    const History = compile('components/PatientEngagementHistory.tsx', {
        react: React,
        swr: {
            __esModule: true,
            default: key => {
                historyKeys.push(key)
                return key
                    ? {
                          data: {
                              events: [
                                  {
                                      id: 90,
                                      event: 'task.reminder',
                                      task_id: 13,
                                      created_at: '2026-12-01T10:00:00Z',
                                      selection_status: 'queued',
                                      deliveries: [
                                          {
                                              id: 91,
                                              channel: 'email',
                                              status: 'accepted',
                                              accepted_at:
                                                  '2026-12-01T10:00:00Z',
                                              attempt_count: 1,
                                              address: 'private@example.test',
                                              body: 'Private message body',
                                          },
                                      ],
                                  },
                              ],
                              meta: { current_page: 1, last_page: 1 },
                          },
                          mutate: async () => {},
                          isValidating: false,
                      }
                    : { mutate: async () => {}, isValidating: false }
            },
        },
        '../context/AuthSessionContext': {
            useAuthSession: () => session,
        },
        '../lib/api': { normalizeAxiosError: error => error },
        '../lib/permissions': {
            getUserPermissionSet: user => new Set(user?.permissions ?? []),
        },
        '../services/communications': service,
        './AppointmentDialog': { appointmentButtonClass: 'button' },
    }).default
    const renderHistory = () =>
        renderToStaticMarkup(React.createElement(History, { patientId: 4 }))
    let historyHtml = renderHistory()
    assert.equal(historyKeys.at(-1)[1], 37)
    assert.match(historyHtml, /Accepted · delivery not confirmed/)
    assert.doesNotMatch(
        historyHtml,
        /private@example\.test|Private message body/,
    )
    session = {
        ...session,
        currentTenant: { id: 42 },
    }
    historyHtml = renderHistory()
    assert.equal(historyKeys.at(-1)[1], 42, 'clinic switch gets a new SWR key')
    session = {
        ...session,
        user: { permissions: ['patients.view'] },
    }
    historyHtml = renderHistory()
    assert.equal(
        historyKeys.at(-1),
        null,
        'missing history grant disables the request',
    )
    assert.match(
        historyHtml,
        /do not have permission to view patient notification history/,
    )
    assert.doesNotMatch(historyHtml, /Follow-up reminder|private@example\.test/)

    console.log(
        'Patient engagement: tenant-scoped history, consent route/scope, delivery state labels and restricted consent permission passed.',
    )
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
})
