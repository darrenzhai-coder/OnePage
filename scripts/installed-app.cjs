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
  const courses = db.prepare(`
    SELECT count(*) AS n FROM courses c JOIN semesters s ON c.semester_id=s.id
    WHERE c.name=? AND s.name=?
  `)
  assert.equal(courses.get(course, '测试学期').n, 1)
  const tasks = db.prepare('SELECT title, due_date FROM tasks WHERE deleted_at IS NULL').all()
  assert(tasks.some(row => row.title.startsWith(course + '作业')))
  const custom = tasks.filter(row => row.title === task)
  assert.equal(custom.length, 1)
  // Accept either local day if the check spans midnight.
  assert(process.argv.slice(2).includes(custom[0].due_date), 'Expected today as the default deadline')
  console.log('Custom task saved with deadline', custom[0].due_date)
  console.log('Restart OK: Help opened, SQLite integrity OK, course and tasks persisted:', tasks.length)
} finally {
  db.close()
}
