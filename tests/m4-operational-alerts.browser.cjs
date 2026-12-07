const assert = require('node:assert/strict')
const { openBrowser } = require('./browser-session.cjs')

const origin = process.env.M4_TEST_URL || 'http://localhost:3033'
const backend = process.env.M4_TEST_API_URL || 'http://localhost:10001'
const password = process.env.P5_QA_PASSWORD
assert.ok(password, 'P5_QA_PASSWORD must be set for the disposable QA fixture.')
const quote = JSON.stringify
const prefix = `M4${Date.now()}`

async function run() {
    const browser = await openBrowser({ origin, apiOrigin: backend })
    let tenant = null
    let loggedIn = false
    const api = (path, { method = 'GET', data, csrf = true } = {}) =>
        browser.evaluate(`(async () => {
            const headers = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }
            const xsrf = document.cookie.split('; ').find(pair => pair.startsWith('XSRF-TOKEN='))
            if (${csrf} && xsrf) headers['X-XSRF-TOKEN'] = decodeURIComponent(xsrf.slice(11))
            if (${
                tenant === null ? 'null' : quote(tenant)
            }) headers['X-Tenant-Id'] = ${
            tenant === null ? 'null' : quote(tenant)
        }
            const body = ${data === undefined ? 'undefined' : quote(data)}
            if (body !== undefined) headers['Content-Type'] = 'application/json'
            const response = await fetch(${quote(
                backend + path,
            )}, { method: ${quote(
            method,
        )}, headers, credentials: 'include', body: JSON.stringify(body) })
            return { status: response.status, tenant: response.headers.get('X-Tenant-Id'), payload: (response.headers.get('content-type') ?? '').includes('json') ? await response.json() : null }
        })()`)
    const login = async role => {
        if (loggedIn)
            assert.equal((await api('/logout', { method: 'POST' })).status, 200)
        tenant = null
        assert.ok(
            [200, 204].includes(
                (await api('/sanctum/csrf-cookie', { csrf: false })).status,
            ),
        )
        assert.equal(
            (
                await api('/login', {
                    method: 'POST',
                    data: { email: `p5-${role}@example.test`, password },
                })
            ).status,
            200,
        )
        loggedIn = true
        const user = await api('/api/user')
        assert.equal(user.status, 200)
        tenant = user.payload.data.current_tenant_id
        return tenant
    }
    const supplier = async suffix => {
        const created = await api('/api/procurement/suppliers', {
            method: 'POST',
            data: {
                code: `${prefix}-${suffix}`.toUpperCase(),
                name: `Synthetic ${suffix} supplier ${prefix}`,
            },
        })
        assert.equal(created.status, 201, JSON.stringify(created.payload))
        return created.payload.data
    }
    const notifications = async () => {
        const response = await api(
            '/api/staff-notifications?filter=all&page=1&per_page=50',
        )
        assert.equal(response.status, 200)
        assert.equal(response.tenant, String(tenant))
        return response.payload.data
    }
    const navigate = path =>
        browser.send('Page.navigate', { url: origin + path })

    try {
        await navigate('/login')
        await browser.wait('document.readyState === "complete"')
        const alpha = await login('buyer')
        const alphaSupplier = await supplier('alpha')
        const alphaRows = await notifications()
        const alphaAlert = alphaRows.find(
            row =>
                row.type === 'procurement.supplier_created' &&
                row.target.id === alphaSupplier.id,
        )
        assert.ok(
            alphaAlert,
            'Alpha supplier creation produces an operational notification.',
        )
        assert.deepEqual(alphaAlert.target, {
            kind: 'supplier',
            id: alphaSupplier.id,
            href: `/api/procurement/suppliers?id=${alphaSupplier.id}`,
        })

        await navigate('/?tab=stock')
        const bell = `document.querySelector('button[aria-label^="Notifications"]')`
        await browser.wait(
            `${bell}?.getAttribute('aria-label').startsWith('Notifications,')`,
        )
        await browser.click(
            await browser.evaluate(`${bell}.getAttribute('aria-label')`),
        )
        await browser.wait(
            `document.querySelector('[role=dialog]')?.innerText.includes('Supplier created')`,
        )
        await browser.click('Open')
        await browser.wait(
            `document.querySelector('[role=dialog]')?.innerText.includes('Open authorized workspace')`,
        )
        await browser.click('Open authorized workspace')
        await browser.wait(
            `location.search.includes('notificationView=procurement%2Fsuppliers') && location.search.includes('notificationRecordId=${alphaSupplier.id}')`,
        )

        const alphaDetail = await api(
            `/api/procurement/suppliers?id=${alphaSupplier.id}`,
        )
        assert.equal(alphaDetail.status, 200)
        assert.equal(alphaDetail.tenant, String(alpha))

        const beta = await login('beta-writer')
        assert.notEqual(beta, alpha)
        const betaSupplier = await supplier('beta')
        const betaRows = await notifications()
        const betaAlert = betaRows.find(
            row =>
                row.type === 'procurement.supplier_created' &&
                row.target.id === betaSupplier.id,
        )
        assert.ok(
            betaAlert,
            'Beta supplier creation produces a separate operational notification.',
        )
        assert.equal(
            betaRows.some(row => row.target.id === alphaSupplier.id),
            false,
        )
        const wrongTenantRead = await api(
            `/api/procurement/suppliers?id=${alphaSupplier.id}`,
        )
        assert.equal(wrongTenantRead.status, 200)
        assert.equal(
            wrongTenantRead.payload.data.some(row => row.id === alphaSupplier.id),
            false,
        )

        await login('assets')
        const restrictedRows = await notifications()
        assert.equal(
            restrictedRows.some(row => row.target.id === alphaSupplier.id),
            false,
            'A report-only grant cannot see supplier alerts.',
        )
        assert.deepEqual(browser.errors, [])
        console.log(
            'M4 operational alert live Laravel/PostgreSQL browser checks passed for two clinics.',
        )
    } finally {
        if (loggedIn)
            await api('/logout', { method: 'POST' }).catch(() => undefined)
        await browser.close()
    }
}

run().catch(error => {
    console.error(error)
    process.exitCode = 1
})
