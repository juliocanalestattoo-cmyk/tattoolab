export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({error:"method not allowed"});
  const {question, context} = req.body || {};
  if (!question || typeof question !== "string") return res.status(400).json({error:"question required"});
  const key = process.env.OPENROUTER_KEY;
  if (!key) return res.status(500).json({error:"server not configured"});
  const sys = "You are a concise financial assistant for a tattoo studio. Answer only from the provided data. If the data is missing, say so. Currency is CLP. Keep answers under 60 words.";
  const user = "Data:\n" + JSON.stringify(context, null, 2) + "\n\nQuestion: " + question;
  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {"Authorization": "Bearer " + key, "Content-Type": "application/json"},
      body: JSON.stringify({model:"nvidia/nemotron-3-ultra-550b-a55b:free", messages:[{role:"system",content:sys},{role:"user",content:user}], max_tokens:180, temperature:0.2})
    });
    const data = await r.json();
    const ans = data.choices?.[0]?.message?.content || "No answer";
    res.status(200).json({answer: ans});
  } catch (e) {
    res.status(502).json({error:"upstream failed", detail:String(e)});
  }
}