import { documentRequest } from "./messages-workspace.js";

export function setupOutageEmail(root: HTMLElement): void {
    const subject = root.querySelector<HTMLInputElement>("#outage-subject");
    const body = root.querySelector<HTMLTextAreaElement>("#outage-body");
    const fieldset = root.querySelector("fieldset");
    const status = root.querySelector<HTMLElement>("#outage-status");
    const list = root.querySelector<HTMLDetailsElement>("#outage-list");
    const send = root.querySelector<HTMLButtonElement>("#outage-send");
    const review = root.querySelector<HTMLButtonElement>("#outage-review");
    let ids: string[] = [], requestID = "";
    function reset(): void {
        ids = [];
        requestID = "";
        list.hidden = true;
        send.hidden = true;
        status.textContent = "";
    }
    subject.oninput = body.oninput = reset;
    review.onclick = async () => {
        reset();
        if (!subject.value.trim() || !body.value.trim()) {
            status.textContent = "Enter a subject and email message.";
            return;
        }
        fieldset.disabled = true;
        status.textContent = "Checking saved email contacts…";
        try {
            const result = await documentRequest("GET","/messages/outage-recipients");
            const recipients: {id:string;name:string;eligible:boolean}[] = result.recipients;
            ids = recipients.filter(r=>r.eligible).map(r=>r.id);
            list.querySelector("ul").replaceChildren(...recipients.map(recipient=>{
                const row=document.createElement("li");
                row.textContent=recipient.name + (recipient.eligible ? " · Email" : " · Skipped");
                return row;
            }));
            list.hidden = !recipients.length;
            const source = result.synced_at && !result.synced_at.startsWith("0001")
                ? " Directory last synced " + new Date(result.synced_at).toLocaleString(undefined,{timeZoneName:"short"}) + "."
                : " Based on locally saved contact records.";
            status.textContent = result.email_enabled ? ids.length+" eligible · "+(recipients.length-ids.length)+" skipped."+source : "Email is disabled. Configure email delivery in Settings.";
            requestID = Array.from(crypto.getRandomValues(new Uint32Array(4)), n=>n.toString(16).padStart(8,"0")).join("");
            send.hidden = !ids.length;
            send.textContent = "Send outage email to "+ids.length;
        } catch(error) { status.textContent=(error as Error).message; }
        finally { fieldset.disabled=false; }
    };
    send.onclick = async () => {
        if (!requestID || !ids.length || fieldset.disabled) return;
        fieldset.disabled=true;
        try {
            const result=await documentRequest("POST","/users/announce",{email_only:true,request_id:requestID,subject:subject.value,message:body.value,users:ids});
            reset();
            status.textContent="Email provider accepted the outage notice. See Deliveries for recipient outcomes. Reference "+result.delivery_id+".";
        } catch(error) {
            status.textContent=(error as Error).message+" Check Deliveries before starting a new broadcast. Reference "+requestID+".";
        } finally { fieldset.disabled=false; }
    };
}
