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
  const endpoint = 'http://127.0.0.1:' + port
  const child = spawn(exe, [], {
    cwd: dirname(exe),
    stdio: 'inherit',
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
      '--remote-debugging-address=127.0.0.1 --remote-debugging-port=' + port }
  })
  const exited = once(child, 'exit')
  let browser, page
  const errors = []
  try {
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw Error('OnePage exited with ' + child.exitCode)
      const targets = await fetch(endpoint + '/json/list').then(r => r.json()).catch(() => [])
      if (targets.some(t => t.type === 'page' && t.url.includes('tauri.localhost'))) break
      await wait(300)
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
  await withApp(19222, onboard)
  await withApp(19223, restart)
}
main().catch(err => { console.error(err); process.exitCode = 1 })
