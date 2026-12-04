const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const project = path.resolve(__dirname, '..')
const nextOrigin = new URL(process.env.NEXT_PUBLIC_BACKEND_URL)
const testOrigin = new URL(process.env.NOTIFICATIONS_TEST_API_URL ?? nextOrigin)
const origin = process.env.NOTIFICATIONS_TEST_URL ?? 'http://localhost:18760'
assert.equal(testOrigin.origin, nextOrigin.origin, 'Browser fixture and Next backend origins must match')

const port = Number(new URL(origin).port)
assert.ok(port > 0, 'Use an explicit port for the isolated notification test server')
const portOwner = spawn('powershell.exe', [
    '-NoProfile',
    '-Command',
    `$connection = Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -First 1; if ($connection) { Get-CimInstance Win32_Process -Filter "ProcessId = $($connection.OwningProcess)" | Select-Object -ExpandProperty CommandLine }`,
], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let existingCommand = ''
portOwner.stdout.on('data', chunk => (existingCommand += chunk))
const portOwnerExit = new Promise(resolve => portOwner.on('close', resolve))

const backend = process.env.NEXT_PUBLIC_BACKEND_URL
const distDir = '.next-notification-browser'
const environment = {
    ...process.env,
    NEXT_PUBLIC_BACKEND_URL: backend,
    NEXT_DIST_DIR: distDir,
}
let server
let timedOut = false

const stopServer = async () => {
    if (!server || server.exitCode !== null) return
    server.kill()
    await Promise.race([
        new Promise(resolve => server.once('exit', resolve)),
        delay(3000),
    ])
    if (server.exitCode === null) server.kill('SIGKILL')
}

const main = async () => {
    await portOwnerExit
    if (existingCommand) {
        throw new Error(
            `Port ${port} is already served by another process. Stop that server before running the isolated browser suite. Process: ${existingCommand.trim()}`,
        )
    }
    const response = await fetch(origin).catch(() => null)
    assert.equal(response, null, `Port ${port} already has an HTTP server`)

    server = spawn(
        process.execPath,
        [
            path.join(project, 'node_modules/next/dist/bin/next'),
            'dev',
            '--hostname',
            new URL(origin).hostname,
            '--port',
            String(port),
        ],
        { cwd: project, env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let output = ''
    server.stdout.on('data', chunk => {
        output += chunk
        process.stdout.write(chunk)
    })
    server.stderr.on('data', chunk => {
        output += chunk
        process.stderr.write(chunk)
    })
    const deadline = Date.now() + 60000
    let ready = false
    while (Date.now() < deadline) {
        if (server.exitCode !== null) throw new Error(`Next server exited early.\n${output}`)
        const page = await fetch(origin).catch(() => null)
        if (page?.ok) {
            ready = true
            break
        }
        await delay(200)
    }
    assert.ok(ready, `Next server did not become ready within 60 seconds.\n${output}`)
    console.log(`Isolated Next test server running at ${origin} with backend origin ${backend} and distDir ${distDir}`)

    const suite = spawn(
        process.execPath,
        [path.join(project, 'tests/staff-notifications.browser.cjs')],
        {
            cwd: project,
            env: {
                ...environment,
                NOTIFICATIONS_TEST_URL: origin,
                NOTIFICATIONS_TEST_API_URL: testOrigin.origin,
            },
            windowsHide: true,
            stdio: 'inherit',
        },
    )
    const exit = new Promise(resolve => suite.once('exit', resolve))
    const result = await Promise.race([
        exit,
        delay(180000).then(() => {
            timedOut = true
            suite.kill()
            return exit
        }),
    ])
    if (timedOut) throw new Error('Notification browser suite exceeded its 180 second timeout.')
    assert.equal(result, 0, `Browser suite exited with ${result}`)
}

main()
    .catch(error => {
        console.error(error)
        process.exitCode = 1
    })
    .finally(stopServer)
