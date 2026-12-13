const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { openBrowser } = require('./browser-session.cjs')

const origin = process.env.P6_TEST_URL || 'http://localhost:3000'
const backend = process.env.P6_TEST_API_URL || 'http://localhost:10000'
const password = process.env.P6_QA_PASSWORD
const fixture = JSON.parse(process.env.P6_QA_FIXTURE || 'null')
assert.ok(password, 'P6_QA_PASSWORD must match the disposable synthetic fixture.')
assert.ok(fixture?.alphaTenantId && fixture?.alphaPatientId && fixture?.alphaDentistId,
    'P6_QA_FIXTURE must contain the IDs emitted by p6-live-notifications-seed.php.')
const q = JSON.stringify
const appointmentDate = new Date(
    Date.now() + (8 + Math.floor(Math.random() * 365)) * 86400000,
).toISOString().slice(0, 10)
let recipientUserId

async function run() {
    const browser = await openBrowser({ origin, apiOrigin: backend })
    let tenant = null
    let loggedIn = false
    const api = (path, { method = 'GET', data, csrf = true, key } = {}) =>
        browser.evaluate(`(async () => {
            const headers = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
            const xsrf = document.cookie.split('; ').find(pair => pair.startsWith('XSRF-TOKEN='))
            if (${csrf} && xsrf) headers['X-XSRF-TOKEN'] = decodeURIComponent(xsrf.slice(11))
            if (${q(tenant)}) headers['X-Tenant-Id'] = ${q(tenant)}
            if (${q(key)}) headers['Idempotency-Key'] = ${q(key)}
            const body = ${data === undefined ? 'undefined' : q(data)}
            if (body !== undefined) headers['Content-Type'] = 'application/json'
            const response = await fetch(${q(backend + path)}, { method: ${q(method)}, headers, credentials: 'include', body: JSON.stringify(body) })
            return { status: response.status, tenant: response.headers.get('X-Tenant-Id'), payload: (response.headers.get('content-type') ?? '').includes('json') ? await response.json() : null }
        })()`)
    const login = async role => {
        if (loggedIn) assert.equal((await api('/logout', { method: 'POST' })).status, 200)
        tenant = null
        assert.ok([200, 204].includes((await api('/sanctum/csrf-cookie', { csrf: false })).status))
        assert.equal((await api('/login', { method: 'POST', data: { email: `p5-${role}@example.test`, password } })).status, 200)
        loggedIn = true
        const user = await api('/api/user')
        assert.equal(user.status, 200)
        tenant = user.payload.data.current_tenant_id
        return tenant
    }
    try {
        await browser.send('Page.navigate', { url: `${origin}/login` })
        await browser.wait('document.readyState === "complete"')
        const alpha = await login('writer')
        assert.equal(alpha, fixture.alphaTenantId)
        await login('buyer')
        recipientUserId = (await api('/api/user')).payload.data.id
        await login('writer')

        const taskCreated = await api('/api/tasks', { method: 'POST', data: {
            assignee_id: recipientUserId,
            due_date: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
            priority: 'normal', description: 'P6 live task notification',
        } })
        assert.equal(taskCreated.status, 201, JSON.stringify(taskCreated.payload))
        const taskId = taskCreated.payload.data.task.id

        const threadCreated = await api('/api/conversation-threads', { method: 'POST', data: {
            subject: 'P6 live internal message', user_ids: [recipientUserId],
        } })
        assert.equal(threadCreated.status, 201, JSON.stringify(threadCreated.payload))
        const threadId = threadCreated.payload.data.thread.id
        const sentMessage = await api(`/api/conversation-threads/${threadId}/messages`, { method: 'POST', data: {
            body: 'P6 live notification message', idempotency_key: `p6-live-${Date.now()}`,
        } })
        assert.equal(sentMessage.status, 201, JSON.stringify(sentMessage.payload))
        const messageId = sentMessage.payload.data.message.id

        const itemCreated = await api('/api/inventory/items', { method: 'POST', data: {
            sku: `P6-${Date.now()}`, name: 'P6 live zero stock', base_unit: 'box',
        } })
        assert.equal(itemCreated.status, 201, JSON.stringify(itemCreated.payload))
        const itemId = itemCreated.payload.data.id
        const threshold = await api(`/api/inventory/items/${itemId}/low-stock-threshold`, { method: 'PATCH', data: { threshold: '0' } })
        assert.equal(threshold.status, 200, JSON.stringify(threshold.payload))

        await login('insurance')
        const patientId = fixture.alphaPatientId
        const association = await api(`/api/patients/${patientId}/insurance-associations`, { method: 'POST', data: {
            unverified_insurer_name: 'P6 Live Synthetic Insurer',
        } })
        assert.equal(association.status, 201, JSON.stringify(association.payload))
        const associationId = association.payload.data.association.id
        const authDraft = await api(`/api/patients/${patientId}/insurance-prior-authorizations`, { method: 'POST', key: randomUUID(), data: {
            association_id: associationId, request_date: appointmentDate,
            treatment_description: 'Synthetic prior authorization', procedure_details: { tooth: '18' },
            requested_amount: '125.50', currency: 'USD',
        } })
        assert.equal(authDraft.status, 201, JSON.stringify(authDraft.payload))
        const authId = authDraft.payload.data.authorization.id
        const authRequested = await api(`/api/patients/${patientId}/insurance-prior-authorizations/${authId}/requests`, { method: 'POST', data: {
            expected_version: 1, communication_channel: 'portal', source_provenance: 'P6 live QA workflow',
        } })
        assert.equal(authRequested.status, 200, JSON.stringify(authRequested.payload))

        const claimCreated = await api(`/api/patients/${patientId}/insurance-claims`, { method: 'POST', data: { association_id: associationId } })
        assert.equal(claimCreated.status, 201, JSON.stringify(claimCreated.payload))
        const claimId = claimCreated.payload.data.claim.id
        const claimLine = await api(`/api/patients/${patientId}/insurance-claims/${claimId}/lines`, { method: 'POST', data: {
            expected_version: 1, treatment_description: 'Synthetic claim exam',
            service_date: appointmentDate, quantity: 1, unit_amount: '25.25', currency: 'JMD',
        } })
        assert.equal(claimLine.status, 201, JSON.stringify(claimLine.payload))
        const claimReady = await api(`/api/patients/${patientId}/insurance-claims/${claimId}/readiness`, { method: 'POST', data: { expected_version: 2 } })
        assert.equal(claimReady.status, 200, JSON.stringify(claimReady.payload))

        await login('writer')
        const created = await api('/api/appointments', { method: 'POST', data: {
            patient_id: patientId, dentist_id: fixture.alphaDentistId, appointment_date_time: `${appointmentDate}T10:00:00`,
            appointment_type: 'Synthetic QA visit', description: 'P6 live notification integration',
        } })
        assert.equal(created.status, 201, JSON.stringify(created.payload))
        const appointmentId = created.payload.data.appointment.id
        const actorFeed = await api('/api/staff-notifications?filter=all&page=1&per_page=50')
        assert.equal(actorFeed.status, 200, JSON.stringify(actorFeed.payload))
        assert.equal(actorFeed.payload.data.some(row => row.target?.id === appointmentId), false, 'Creator is excluded from appointment notifications')
        await login('buyer')
        const feed = await api('/api/staff-notifications?filter=all&page=1&per_page=50')
        assert.equal(feed.status, 200, JSON.stringify(feed.payload))
        const alert = feed.payload.data.find(row => row.type === 'appointment.activity' && row.target.id === appointmentId)
        assert.ok(alert, 'Eligible clinic staff receive the appointment creation alert')
        const taskAlert = feed.payload.data.find(row => row.type === 'task.assigned' && row.target.id === taskId)
        assert.ok(taskAlert, 'Task assignment notification is delivered to the assignee')
        const messageAlert = feed.payload.data.find(row => row.type === 'message.received' && row.target.id === threadId)
        assert.ok(messageAlert, 'Internal message notification is delivered to the recipient')
        const inventoryAlert = feed.payload.data.find(row => row.type === 'inventory.low_stock' && row.target.id === itemId)
        assert.ok(inventoryAlert, 'Low-stock workflow emits an inventory alert')
        const priorAuthAlert = feed.payload.data.find(row => row.type === 'insurance.prior_authorization_status_changed' && row.target.id === authId)
        assert.ok(priorAuthAlert, 'Prior authorization transition emits an insurance alert')
        const claimAlert = feed.payload.data.find(row => row.type === 'insurance.claim_status_changed' && row.target.id === claimId)
        assert.ok(claimAlert, 'Claim readiness transition emits an insurance alert')
        assert.equal(feed.tenant, String(alpha))

        const taskTarget = await api(`/api/tasks/${taskId}`)
        assert.equal(taskTarget.status, 200)
        const messageTarget = await api(`/api/conversation-threads/${threadId}`)
        assert.equal(messageTarget.status, 200)
        assert.ok(messageTarget.payload.data.thread.id === threadId)
        const stockTarget = await api(`/api/inventory/reports/low-stock?item_id=${itemId}`)
        assert.equal(stockTarget.status, 200)
        const priorAuthTarget = await api(`/api/patients/${patientId}/insurance-prior-authorizations/${authId}`)
        assert.equal(priorAuthTarget.status, 200)
        const claimTarget = await api(`/api/patients/${patientId}/insurance-claims/${claimId}`)
        assert.equal(claimTarget.status, 200)
        const target = await api(`/api/appointments/${appointmentId}`)
        assert.equal(target.status, 200)
        assert.equal(target.payload.data.appointment.id, appointmentId)
        await browser.send('Page.navigate', { url: `${origin}/?tab=dashboard` })
        await browser.wait('document.readyState === "complete"')
        await browser.wait('document.querySelector(\'button[aria-label^="Notifications"]\')')
        const bellLabel = await browser.evaluate(`document.querySelector('button[aria-label^="Notifications"]').getAttribute('aria-label')`)
        await browser.click(bellLabel)

        const openTarget = async (label, heading, sourceText, operational = false) => {
            await browser.wait(`Array.from(document.querySelectorAll('[role=dialog] li')).some(row => row.innerText.includes(${q(label)}))`)
            await browser.evaluate(`(() => {
                const row = Array.from(document.querySelectorAll('[role=dialog] li')).find(item => item.innerText.includes(${q(label)}))
                Array.from(row.querySelectorAll('button')).find(button => button.textContent.trim() === 'Open').click()
            })()`)
            await browser.wait(`document.querySelector('[role=dialog]')?.innerText.includes(${q(heading)})`)
            if (operational) {
                await browser.wait("document.querySelector('[role=dialog]')?.innerText.includes('Open authorized workspace')")
            } else {
                await browser.wait(`document.querySelector('[role=dialog]')?.innerText.includes(${q(sourceText)})`)
            }
            await browser.click('Back to notifications')
        }
        await openTarget('New internal message', 'Internal conversation', `#${threadId}`)
        await openTarget('Task assigned', 'Task details', 'P6 live task notification')
        await openTarget('Low-stock inventory alert', 'Low-stock inventory alert', '', true)
        await openTarget('Prior authorization status changed', 'Prior authorization status changed', '', true)
        await openTarget('Insurance claim status changed', 'Insurance claim status changed', '', true)
        await browser.wait("document.querySelector('[role=dialog]')?.innerText.includes('Appointment activity')")
        await browser.click('Open')
        await browser.wait("document.querySelector('[role=dialog]')?.innerText.includes('Appointment details')")
        await browser.wait(`document.querySelector('[role=dialog]')?.innerText.includes(${q(fixture.alphaPatientName)})`)
        await browser.click('Open calendar')
        await browser.wait('location.search.includes("tab=calendar")')

        await login('beta-writer')
        assert.equal(tenant, fixture.betaTenantId)
        const betaFeed = await api('/api/staff-notifications?filter=all&page=1&per_page=50')
        assert.equal(betaFeed.status, 200)
        assert.equal(betaFeed.tenant, String(fixture.betaTenantId))
        const alphaTargets = [appointmentId, taskId, threadId, itemId, authId, claimId]
        assert.equal(betaFeed.payload.data.some(row => alphaTargets.includes(row.target.id)), false,
            'Alpha source notifications do not cross into beta.')
        await login('reporter')
        const limitedFeed = await api('/api/staff-notifications?filter=all&page=1&per_page=50')
        assert.equal(limitedFeed.status, 200)
        assert.equal(limitedFeed.payload.data.some(row => alphaTargets.includes(row.target.id)), false,
            'A limited beta report grant cannot see alpha source records.')
        assert.deepEqual(browser.errors, [])
        console.log(`Live notification flows passed for appointment ${appointmentId}, task ${taskId}, message thread ${threadId}, inventory item ${itemId}, prior authorization ${authId}, and claim ${claimId} in clinic ${alpha}.`)
    } finally {
        if (loggedIn) await api('/logout', { method: 'POST' }).catch(() => undefined)
        await browser.close()
    }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
