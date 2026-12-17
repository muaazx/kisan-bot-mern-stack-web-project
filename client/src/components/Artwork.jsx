const paths = {
  schemes: 'M2 9l10-6 10 6H2ZM5 12v6m7-6v6m7-6v6M2 21h20',
  weather: 'M4 11a4.5 4.5 0 1 1 8.6-3.2M8 1v2M1 8h2M3 3l1.4 1.4M14 3l-1.4 1.4M8 20a4 4 0 1 1 .8-7.9A5.6 5.6 0 0 1 19.6 14a3.1 3.1 0 0 1-.6 6Z',
  rates: 'M3 21 18 6m-4 4c-1-5 2-8 7-8 0 5-2 8-7 8ZM9 15C5 13 4 10 6 6c4 2 5 5 3 9Zm0 0c4-2 7-1 9 3-4 2-7 1-9-3Zm-4 4c-3-1-4-4-3-7m3 7c1 3 4 4 7 3',
  chat: 'M5 5h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-9l-5 3v-3a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM7 12h.1m4.9 0h.1m4.9 0h.1',
  calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18',
}

export function Icon({ name }) {
  return (
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}

export function Illustration({ name }) {
  return (
    <svg className="art" viewBox="0 0 208 142" aria-hidden="true">
      <ellipse cx="104" cy="125" rx="59" ry="4" fill="var(--border-subtle)" />
      <path d="M28 79C11 27 104 4 147 33s37 67-4 79S40 115 28 79" fill="var(--surface-subtle)" />
      <g strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" stroke="var(--accent-soft-text)" fill="none">
        {name === 'weather' && <>
          <g stroke="var(--warn-text)" strokeWidth="3.5">
            <circle cx="82" cy="59" r="28" fill="var(--harvest)" />
            <path d="M82 12v9m0 76v9M35 59h9m76 0h9M48 25l7 7m54 54 7 7m0-68-7 7M55 86l-7 7"/>
          </g>
          <path d="M79 109a20 20 0 1 1 5-39 31 31 0 0 1 61 2 18.5 18.5 0 1 1 2 37Z" fill="var(--surface-card)"/>
          <path d="M63 92q3 14 18 14h66q16 0 16-16-6 10-18 9H80q-11 0-17-7" fill="var(--accent-soft-bg)" stroke="none"/>
          <path d="M99 69q5-13 17-13" stroke="var(--control-edge)"/>
          <path d="M27 93h20m-7 9h13m109-43h20m-14 8h9" stroke="var(--control-edge)" strokeWidth="2.2"/>
        </>}
        {name === 'rates' && <>
          <path d="M74 52 60 25q38 8 68-1l-9 28c50 61 26 65-18 65s-73-4-27-65Z" fill="var(--warn-bg)"/>
          <path d="M70 49h53v9H70z" fill="var(--accent-primary)"/>
          <path d="M95 104q-3-24 23-32 1 25-23 32ZM95 104l13-18"/>
          <circle cx="143" cy="96" r="22" fill="var(--harvest)"/>
          <path d={paths.rates} transform="translate(131 84)" strokeWidth="2"/>
        </>}
        {name === 'chat' && <>
          <path d="M104 51V29Q85 30 82 14q21-1 22 15 4-17 24-16-2 16-24 16" fill="var(--accent-primary)"/>
          <rect x="47" y="66" width="114" height="25" rx="10" fill="var(--harvest)"/>
          <rect x="57" y="45" width="94" height="67" rx="26" fill="var(--surface-card)"/>
          <path d="M82 72v6m44-6v6m-32 9q10 12 20 0" strokeWidth="5"/>
        </>}
        <path d="M159 21v12m-6-6h12M24 54v8m-4-4h8" stroke="var(--control-edge)" strokeWidth="2.5"/>
      </g>
    </svg>
  )
}
