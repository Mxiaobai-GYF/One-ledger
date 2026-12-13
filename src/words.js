// 「随便学个词」：从公开词典接口随机拿一个英文词 + 释义 + 例句。
// 断网或接口挂了就退回本地词库，保证卡片永远有内容。

const FALLBACK_WORDS = [
  {
    word: 'sprout',
    phonetic: '/spraʊt/',
    pos: 'verb',
    meaning: '发芽；长出',
    example: 'A tiny idea began to sprout in his mind.',
    sentence: '他心里冒出一个小小的念头。',
  },
  {
    word: 'ledger',
    phonetic: '/ˈledʒə(r)/',
    pos: 'noun',
    meaning: '账簿；总账',
    example: 'Every entry in the ledger should be traceable.',
    sentence: '账簿里的每一笔都应当可追溯。',
  },
  {
    word: 'frugal',
    phonetic: '/ˈfruːɡl/',
    pos: 'adjective',
    meaning: '节俭的；花钱克制的',
    example: 'She lives a frugal life, yet never feels poor.',
    sentence: '她过得很节俭，却从不觉得拮据。',
  },
  {
    word: 'sturdy',
    phonetic: '/ˈstɜːdi/',
    pos: 'adjective',
    meaning: '结实的；稳固的',
    example: 'A sturdy plan lasts longer than a clever one.',
    sentence: '稳的计划比巧的计划活得更久。',
  },
  {
    word: 'tinker',
    phonetic: '/ˈtɪŋkə(r)/',
    pos: 'verb',
    meaning: '小修小改；琢磨',
    example: 'He tinkered with the layout all afternoon.',
    sentence: '他一下午都在琢磨排版。',
  },
  {
    word: 'threshold',
    phonetic: '/ˈθreʃhəʊld/',
    pos: 'noun',
    meaning: '门槛；临界值',
    example: 'Small habits cross the threshold into real change.',
    sentence: '小习惯越过门槛就会变成真变化。',
  },
  {
    word: 'modest',
    phonetic: '/ˈmɒdɪst/',
    pos: 'adjective',
    meaning: '适度的；不大的',
    example: 'A modest income, managed well, beats a big one wasted.',
    sentence: '管理得当的适度收入，胜过被挥霍的大收入。',
  },
  {
    word: 'solace',
    phonetic: '/ˈsɒləs/',
    pos: 'noun',
    meaning: '慰藉',
    example: 'Writing things down gives him a quiet solace.',
    sentence: '把事写下来，能给他安静的慰藉。',
  },
  {
    word: 'vivid',
    phonetic: '/ˈvɪvɪd/',
    pos: 'adjective',
    meaning: '鲜明的；生动的',
    example: 'The receipts painted a vivid picture of December.',
    sentence: '这些账单把十二月描绘得清清楚楚。',
  },
  {
    word: 'linger',
    phonetic: '/ˈlɪŋɡə(r)/',
    pos: 'verb',
    meaning: '停留；迟迟不去',
    example: 'The smell of coffee lingered in the kitchen.',
    sentence: '厨房里还留着咖啡的味道。',
  },
  {
    word: 'temper',
    phonetic: '/ˈtempə(r)/',
    pos: 'verb',
    meaning: '缓和；调节',
    example: 'He learned to temper ambition with patience.',
    sentence: '他学会用耐心去调和野心。',
  },
  {
    word: 'diligent',
    phonetic: '/ˈdɪlɪdʒənt/',
    pos: 'adjective',
    meaning: '勤勉的；认真的',
    example: 'Diligent notes make the月底结算 painless.',
    sentence: '记笔记勤快，月底对账就不疼。',
  },
]

const pick = (list) => list[Math.floor(Math.random() * list.length)]

const translateSentenceFallback = (example) => {
  const table = {
    sprout: '小小的念头在心里发了芽。',
    ledger: '账簿里的每一笔都该有出处。',
  }
  return table[example] || ''
}

export async function fetchWord(signal) {
  const fallback = pick(FALLBACK_WORDS)
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6000)
    const random = await fetch('https://random-word-api.herokuapp.com/word?number=1&length=5', {
      signal: signal || controller.signal,
    })
    clearTimeout(timer)
    if (!random.ok) throw new Error('random word failed')
    const list = await random.json()
    const word = Array.isArray(list) ? String(list[0] || '') : ''
    if (!/^[a-z]+$/.test(word)) throw new Error('bad word')

    const dict = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${word}`)
    if (!dict.ok) throw new Error('dictionary failed')
    const data = await dict.json()
    const entry = Array.isArray(data) ? data[0] : null
    const phonetic = entry?.phonetic || entry?.phonetics?.find((item) => item.text)?.text || ''
    const meaning = entry?.meanings?.find((item) => item.definitions?.length)
    const definition = meaning?.definitions?.[0]
    if (!definition?.definition) throw new Error('no definition')

    return {
      word,
      phonetic,
      pos: meaning?.partOfSpeech || '',
      meaning: definition.definition,
      example: definition.example || '',
      sentence: translateSentenceFallback(word),
      online: true,
    }
  } catch (error) {
    return { ...fallback, online: false }
  }
}

export { FALLBACK_WORDS }