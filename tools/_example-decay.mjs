// Example of a tool of your own. Copy it to a name without the leading _ (tools/decay.mjs) and restart the app.
// A tool runs inside the app with your full rights, unlike run_python: only add code that you trust.
export default {
  name: 'decay',
  description: 'Activity of a radioactive source after some time.',
  parameters: {
    type: 'object',
    properties: {
      activity_kBq: { type: 'number', description: 'Activity at the start, in kBq' },
      half_life_years: { type: 'number' },
      years: { type: 'number', description: 'Time that has passed, in years' },
    },
    required: ['activity_kBq', 'half_life_years', 'years'],
  },
  doing: 'Working out the decay', // shown while it runs
  done: 'Worked out the decay', // shown afterwards
  web: false, // true: switched off together with the Web button
  // Return a text for the model, or { text, label, sources: [{ title, url }] }. ctx has signal (stop button), web and budget (tokens).
  async run({ activity_kBq, half_life_years, years }, ctx) {
    return `${(activity_kBq * 2 ** (-years / half_life_years)).toPrecision(4)} kBq`;
  },
};
