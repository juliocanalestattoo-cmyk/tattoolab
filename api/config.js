export default async function handler(req, res) {
  // Only expose public Supabase credentials
  const config = {
    supabaseUrl: process.env.SUPABASE_URL,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY
  };
  
  // Validate required env vars
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    return res.status(500).json({ error: 'Supabase configuration missing' });
  }
  
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
  res.status(200).json(config);
}