/*
 * Vertical scanline algorithm adapted from hughsk/flood-fill 0.1.1
 * https://github.com/hughsk/flood-fill/blob/d8baa46b32a0deea1fd427dd0a6e4edeb2366c59/index.js
 *
 * MIT License
 * Copyright (c) 2013 Hugh Kennedy
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// Flat, row-major board. Mark visited cells on a copy and keep the exact
// members of each region so a click anywhere in that region has the same effect.
function fill(grid, start, width) {
  const value = grid[start]
  const stack = [start]
  const cells = []
  while (stack.length) {
    const current = stack.pop()
    if (grid[current] !== value) continue

    let north = current
    let south = current
    while (north >= width && grid[north - width] === value) north -= width
    while (south + width < grid.length && grid[south + width] === value) south += width
    for (let i = north; i <= south; i += width) {
      grid[i] = null
      cells.push(i)
      if (i % width > 0 && grid[i - 1] === value) stack.push(i - 1)
      if (i % width < width - 1 && grid[i + 1] === value) stack.push(i + 1)
    }
  }
  return cells
}

export function groups(board, width) {
  const grid = board.slice()
  const found = []
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === null) continue
    const cells = fill(grid, i, width)
    if (cells.length >= 3) found.push(cells)
  }
  return found
}

// Use the very same gravity for a live deal and its preview. Holes stay null
// on the client so a forecast can never depend on an undisclosed random draw.
export function settle(board, cells, width, draw = () => null) {
  const next = board.slice()
  const fall = Array(board.length).fill(0)
  for (const cell of cells) next[cell] = null
  for (let x = 0; x < width; x++) {
    let dst = board.length - width + x
    for (let i = dst; i >= 0; i -= width) {
      if (next[i] === null) continue
      fall[dst] = (dst - i) / width
      next[dst] = next[i]
      dst -= width
    }
    const distance = Math.floor(dst / width) + 1
    for (; dst >= 0; dst -= width) {
      next[dst] = draw()
      fall[dst] = distance
    }
  }
  return { board: next, fall }
}
