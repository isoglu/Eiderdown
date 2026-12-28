---
title: Everything at once
tags: [test, area/one]
author:
  name: A. Person
  role: tester
---
# Everything at once

[TOC]

## Text

This has ==a highlight==, a #topic tag, :rocket: an emoji, `code`, H~2~O and a [link](Other.md#second-part). %%a private note%% Next word.

A claim [@eisenhardt1989, p. 534; @yin2018] and @yin2018 says more. Unknown [@nobody2020].

He {++added this++} and {--removed that--} and {~~old~>new~~} text.{>>Is this right?<<} And {==marked==}{>>with a comment<<}.

> [!todo] Check this
> A callout with *text*.

Term
: The first definition
: A second one

- [ ] open task
- [/] half done
- [x] done
  - child item
  - another child

## Table

| Item | Count | Done |
| --- | ---: | :-: |
| Pears | 12 | [x] |
| Apples | 3 | [ ] |

## Code and diagrams

```js
const a = 1 // a comment
console.log(a + 1)
```

```mermaid
graph LR
  A[Start] --> B{Choice} --> C[End]
```

```dot
digraph { rankdir=LR; a -> b -> c; a -> c }
```

$$
\newcommand{\R}{\mathbb{R}} f: \R \to \R,\quad \ce{H2O}
$$

\newpage

## Embeds

![[Other#Second part]]

![Icon|120](assets/icon.png)

<details><summary>More</summary>

Hidden text here.

</details>

שלום עולם, this is right to left.

Footnote here.[^1]

[^1]: The note text.
