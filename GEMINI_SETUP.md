# Gemini story drafting setup

Movie Planner's **Story Draft** feature uses Gemini through a local PowerShell server. The API key stays out of the website's JavaScript and is read from the PowerShell process environment.

## Set up and run

1. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/app/apikey). Keep it private.
2. Open PowerShell in the Dreamora project folder.
3. Enter the key using the secure prompt and start the local server:

   ```powershell
   $secureKey = Read-Host "Gemini API key" -AsSecureString
   $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
   try {
     $env:GEMINI_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
   } finally {
     [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
   }
   .\server.ps1
   ```

4. Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser. Open Movie Planner, fill in a prompt or brainstorm notes, select **Story Draft**, and choose **Generate story draft**.
5. To stop the server, press **Ctrl+C** in its PowerShell window.

The key is held in that PowerShell process's environment while it runs; do not share that process or paste the key into website code. The server listens only on `127.0.0.1` and serves only the site's HTML, CSS, and JavaScript files.

The server defaults to the `gemini-3.8-flash` model. If needed, set `GEMINI_MODEL` in the same PowerShell window before starting the server to use another model available to your API key.

Your prompt and brainstorm notes are sent to Gemini to generate the draft. The request opts out of interaction storage (`store = false`), but Gemini API usage may still be subject to Google's terms, quotas, availability, and pricing. If generation fails, check that the key is active and that your account has available quota.
