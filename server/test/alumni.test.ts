/**
 * Alumni role tests. Need a running MongoDB; use their own throwaway database (smuhub_test_alumni by default,
 * override with MONGODB_URI_TEST_ALUMNI), dropped at the end.
 *   npm test
 */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config/env.js'
import { SESSION_COOKIE } from '../src/lib/session.js'
import { User } from '../src/models/User.js'
import { dropTestDb } from './db.js'

const MONGO = process.env.MONGODB_URI_TEST_ALUMNI ?? 'mongodb://127.0.0.1:27017/smuhub_test_alumni'
const SECRET = 'test-secret-that-is-long-enough-for-hs256-signing'
const app = createApp(loadConfig({ NODE_ENV: 'test', MONGODB_URI: MONGO, JWT_SECRET: SECRET, ALLOWED_EMAIL_DOMAINS: 'medtech.tn,msb.tn' }))

let lina = '', karim = ''
const cookie = (id: string) => `${SESSION_COOKIE}=${jwt.sign({}, SECRET, { subject: id, expiresIn: 60 })}`
const as = (id: string) => ({
  get: (path: string) => request(app).get(path).set('Cookie', cookie(id)),
  post: (path: string, body: object = {}) => request(app).post(path).set('Cookie', cookie(id)).send(body),
})
const VOICE_POST = { title: 'The library closes too early', body: 'Exam season is when we need it most.', category: 'facilities' }
const QUESTION = { title: 'What does a LEFT JOIN return?', body: 'Lab 4 uses it and I do not see the difference.', courseCode: 'CS224' }
const NOTICE = { title: 'Internship at Vermeg', body: 'Vermeg is hiring summer interns, send your CV.' }

before(async () => {
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 3000 })
  await mongoose.connection.dropDatabase()
  const base = { passwordHash: 'x', major: 'CS', year: 2 }
  lina = (await User.create({ ...base, email: 'lina.haddad@medtech.tn', firstName: 'Lina', lastName: 'Haddad' }))._id.toString()
  karim = (await User.create({ ...base, email: 'karim.mansour@msb.tn', firstName: 'Karim', lastName: 'Mansour', role: 'alumni' }))._id.toString()
})
after(dropTestDb)

describe('alumni role: identity', () => {
  it('flags an alumni on their public profile and nobody else', async () => {
    const a = await as(lina).get(`/api/users/${karim}`)
    assert.equal(a.status, 200)
    assert.equal(a.body.user.alumni, true)
    assert.equal((await as(karim).get(`/api/users/${lina}`)).body.user.alumni, false)
  })

  it('never sends the raw role to other students', async () => {
    const res = await as(lina).get(`/api/users/${karim}`)
    assert.equal('role' in res.body.user, false)
  })

  it('gives an alumni their own role on /api/me', async () => {
    const res = await as(karim).get('/api/me')
    assert.equal(res.status, 200)
    assert.equal(res.body.me.role, 'alumni')
  })

  it('cannot be granted through PATCH /api/me', async () => {
    const res = await request(app).patch('/api/me').set('Cookie', cookie(lina)).send({ bio: 'Hi', role: 'alumni' })
    assert.equal(res.status, 200)
    assert.equal(res.body.me.role, 'student')
  })
})

describe('alumni role: permissions', () => {
  it('keeps alumni out of rentals while students keep access', async () => {
    const a = await as(karim).get('/api/rentals')
    assert.equal(a.status, 403)
    assert.equal(a.body.error.code, 'forbidden')
    assert.equal((await as(karim).post('/api/rentals', { title: 'Casio fx-991' })).status, 403)
    assert.equal((await as(lina).get('/api/rentals')).status, 200)
  })

  it('lets alumni read Campus Voice but not post, reply or vote', async () => {
    assert.equal((await as(karim).get('/api/voice')).status, 200)
    const blocked = await as(karim).post('/api/voice', VOICE_POST)
    assert.equal(blocked.status, 403)
    assert.equal(blocked.body.error.code, 'forbidden')
    const posted = await as(lina).post('/api/voice', VOICE_POST)
    assert.equal(posted.status, 201)
    const id = posted.body.thread.id
    assert.equal((await as(karim).get(`/api/voice/${id}`)).status, 200)
    assert.equal((await as(karim).post(`/api/voice/${id}/vote`)).status, 403)
    assert.equal((await as(karim).post(`/api/voice/${id}/replies`, { body: 'Agreed, open it until midnight.' })).status, 403)
    const reply = await as(lina).post(`/api/voice/${id}/replies`, { body: 'Same for the weekend hours.' })
    assert.equal(reply.status, 201)
    assert.equal((await as(karim).post(`/api/voice/replies/${reply.body.reply.id}/vote`)).status, 403)
  })

  it('keeps Questions open to alumni', async () => {
    assert.equal((await as(karim).post('/api/questions', QUESTION)).status, 201)
  })

  it('lets alumni pin announcements, students cannot', async () => {
    const pinned = await as(karim).post('/api/announcements', { ...NOTICE, pinned: true })
    assert.equal(pinned.status, 201)
    assert.equal(pinned.body.announcement.pinned, true)
    assert.equal((await as(lina).post('/api/announcements', { ...NOTICE, pinned: true })).status, 403)
  })
})
