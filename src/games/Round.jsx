import React from 'react'
import { rulesFor } from '../../shared/arcade.mjs'
import { commitDelay } from '../../shared/snake.mjs'
import { useTime } from './Arcade'
import './rule-previews.css'
import Match from './Match'
import Memory from './Memory'
import { Search, Duel } from './Duel'
import Snake from './Snake'
import Lights from './Lights'
import Catch from './Catch'
import './fair-boards.css'

export default function Round(board) {
  const { g } = board
  return g.kind === 'memory' ? (
    <Memory {...board} faces={g.faces} />
  ) : g.kind === 'snake' ? (
    <SnakeRound {...board} faces={g.faces} />
  ) : g.kind === 'match' ? (
    <Match {...board} catalog={g.faces} />
  ) : g.kind === 'lights' ? (
    <Lights {...board} />
  ) : g.kind === 'catch' ? (
    <Catch {...board} />
  ) : g.searching ? (
    <Search {...board} />
  ) : (
    <Duel {...board} />
  )
}
function SnakeRound(props) {
  const ready = useTime(props.g.end - commitDelay - rulesFor('snake', props.g.medal).seconds * 1000)
  return <Snake {...props} ready={ready} />
}
