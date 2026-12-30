// Exercise the real installed WebView2 app on a fresh GitHub-hosted Windows runner.
const { chromium } = require('playwright-core')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')
const { DatabaseSync } = require('node:sqlite')
const { join, dirname } = require('node:path')
const assert = require('node:assert/strict')

const exe = process.argv[2]
const dbPath = join(process.env.APPDATA, 'com.team.studentworkbench', 'sw.db')
const course = '测试课程'
const task = '整理测试笔记'

async function withApp(port, run) {
  let endpoint
  const child = spawn(exe, [], {
    cwd: dirname(exe),
    stdio: 'ignore',
    env: { ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: join(process.env.RUNNER_TEMP, 'onepage-webview'),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port }
  })
  const exited = once(child, 'exit')
  let browser, page
  const errors = []
  try {
    for (let i = 0; i < 100 && !endpoint; i++) {
      if (child.exitCode !== null) throw Error('OnePage exited with ' + child.exitCode)
      for (const host of ['127.0.0.1', '[::1]']) {
        const url = 'http://' + host + ':' + port
        const targets = await fetch(url + '/json/list').then(r => r.json()).catch(() => [])
        if (targets.some(t => t.type === 'page')) {
          console.log('WebView ready', url, targets.map(t => t.url.slice(0,60)))
          endpoint = url
          break
        }
      }
      await wait(300)
    }
    if (!endpoint) {
      require('node:child_process').execFileSync('pwsh', ['-NoProfile', '-Command',
        'Get-CimInstance Win32_Process -Filter "Name=\'msedgewebview2.exe\'" | Where-Object { $_.CommandLine -match "student-workbench|onepage-webview" } | ForEach-Object { $_.ProcessId; [regex]::Matches($_.CommandLine,"--remote-debugging-port=\\d+").Value }'
      ], {stdio:'inherit'})
      throw Error('No WebView endpoint')
    }
    browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 })
    page = browser.contexts()[0].pages().find(p => p.url().includes('tauri.localhost'))
    assert(page, 'Missing OnePage WebView')
    page.setDefaultTimeout(15000)
    page.on('pageerror', err => errors.push(err.message))
    await run(page)
    assert.deepEqual(errors, [], 'Uncaught WebView errors: ' + errors.join(', '))
    assert.equal(child.exitCode, null)
  } catch (err) {
    if (page) console.error((await page.locator('body').innerText({ timeout: 2000 }).catch(() => '')).slice(-900))
    throw err
  } finally {
    await browser?.close().catch(() => {})
    // Closing the window normally hides it to the tray. Stop only our own process.
    if (child.exitCode === null && !child.signalCode) child.kill()
    await exited
  }
}

async function onboard(page) {
  const byId = id => page.getByTestId(id)
  const next = () => byId('onboarding-next').click()
  await next()
  await byId('semester-name').fill('测试学期')
  await next()
  await byId('course-name').fill(course)
  await byId('course-add').click()
  await byId('course-list').getByText(course, { exact: false }).first().waitFor()
  await next()
  await byId('template-course-homework').check()
  if (process.env.TEST_FREE_TASK === 'yes') await byId('free-task').fill(task)
  await next()
  await byId('onboarding-skip-4').waitFor()
  await next()
  const landing = byId('onboarding-landing-bar')
  await landing.or(page.getByText(/初始化失败/)).first().waitFor()
  assert(await landing.isVisible(), 'Onboarding did not save')
  console.log('First launch:', await landing.innerText())
  await page.getByLabel('关闭提示').click()
}

async function restart(page) {
  await page.getByRole('button', { name: '帮助', exact: true }).click()
  await page.getByRole('dialog', { name: /帮助$/ }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.getByTestId('onboarding-next').count(), 0)
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert.equal(db.prepare('SELECT count(*) AS n FROM courses c JOIN semesters s ON c.semester_id=s.id WHERE c.name=? AND s.name=?').get(course, '测试学期').n, 1)
    const tasks = db.prepare('SELECT title FROM tasks WHERE deleted_at IS NULL').all()
    assert(tasks.some(row => row.title.startsWith(course + '作业')))
    if (process.env.TEST_FREE_TASK === 'yes') assert(tasks.some(row => row.title === task))
    console.log('Restart OK: Help opened, SQLite integrity OK, course and tasks persisted:', tasks.length)
  } finally {
    db.close()
  }
}

async function main() {
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
  await withApp(9222, onboard)
  await withApp(9223, restart)
}
main().catch(err => { console.error(err); process.exitCode = 1 })
