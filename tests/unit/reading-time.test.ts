import assert from 'node:assert/strict'
import { test } from 'node:test'

import { calculateReadingTime } from '../../src/lib/blogData.ts'

const words = (count: number) => Array(count).fill('word').join(' ')

test('the reading time counts the words of a post, 200 a minute', () => {
  assert.equal(calculateReadingTime(`<p>${words(200)}</p>`), 1)
  assert.equal(calculateReadingTime(`<p>${words(201)}</p>`), 2)
  assert.equal(
    calculateReadingTime(`<h2>${words(5)}</h2><p>${words(1000)}</p>`),
    6,
  )
})

test('the last word of a block is not joined to the first of the next', () => {
  const blocks = Array(400).fill('<p>word</p>').join('')

  assert.equal(calculateReadingTime(blocks), 2)
})

test("what a snippet's demo runs or keeps aside is not read", () => {
  const unread = [
    `<style>${words(500)}</style>`,
    `<script type="module">${words(500)}</script>`,
    `<template>${words(500)}</template>`,
  ].join('')

  assert.equal(calculateReadingTime(`<p>${words(200)}</p>${unread}`), 1)
})

test('punctuation alone is not a word, and a post takes a minute at least', () => {
  assert.equal(
    calculateReadingTime(`<p>${Array(300).fill('—').join(' ')}</p>`),
    1,
  )
  assert.equal(calculateReadingTime(''), 1)
})
