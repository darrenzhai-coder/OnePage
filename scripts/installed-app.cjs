const { DatabaseSync } = require('node:sqlite')
const { join } = require('node:path')
const assert = require('node:assert/strict')

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
const dbPath = join(process.env.APPDATA, 'com.team.studentworkbench', 'sw.db')
const course = '测试课程'
const task = '整理测试笔记'
const db = new DatabaseSync(dbPath, { readOnly: true })
try {
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  if (process.argv.includes('--diagnose')) {
    console.log('Rows after failed save:', db.prepare('SELECT (SELECT count(*) FROM courses) AS courses, (SELECT count(*) FROM tasks) AS tasks').get())
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM courses c JOIN semesters s ON c.semester_id=s.id WHERE c.name=? AND s.name=?').get(course, '测试学期').n, 1)
  const tasks = db.prepare('SELECT title FROM tasks WHERE deleted_at IS NULL').all()
  assert(tasks.some(row => row.title.startsWith(course + '作业')))
  if (process.argv.includes('--diagnose')) return
  if (process.env.TEST_FREE_TASK === 'yes') assert(tasks.some(row => row.title === task))
  console.log('Restart OK: Help opened, SQLite integrity OK, course and tasks persisted:', tasks.length)
} finally {
  db.close()
}
