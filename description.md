I would like to make a constantly moving 8-puzzle display as follows:

- it is on a 32 by 32 pixel grid (expanded in size so it is easy to see), where
  each pixel looks like the pixels on the PIXOO-MAX display

- the grid is divided into 3 x 3, with the eight numbers 1 to 8, and a blank
  tile

- it follows the rules of the usual 8-puzzle: any orthogonally adjacent tile and
  swap positions with the blank

- the program runs continuously in these modes:

  - scrambling: the random numbers are swapped into the blank (with no move
    undoing the most recent one) until is nicely scrambled

  - solving: the pieces move to to the solved state from the current state,
    tiles slowly sliding until it is all solved

  - admiring: in this state the puzzle has just been solved, and so movement
    pauses for a while to allow the puzzle to be admired; after time is up it
    moves to the scrambling state and continues forever

I would like this to by in JavaScript, to make it easy to share on the web.
Eventually, I would like to convert it ot work on the actual PIXOO-MAX.
