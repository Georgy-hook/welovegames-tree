import { createContext } from 'react'

// Only the open rankings consume live names and portraits. Tree growth and
// presence packets should never trigger another render of a game in progress.
export const PlayerDirectory = createContext([])
