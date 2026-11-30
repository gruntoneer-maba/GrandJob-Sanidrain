// Live email test for the Android email library (Angus Mail), run on a normal
// JVM in CI against tests/smtp_capture.py. Mirrors the settings in
// GrandJobNativePlugin.sendMail. Usage: java MailSmoke PORT
import jakarta.mail.Authenticator;
import jakarta.mail.Message;
import jakarta.mail.PasswordAuthentication;
import jakarta.mail.Session;
import jakarta.mail.Transport;
import jakarta.mail.AuthenticationFailedException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import jakarta.mail.internet.MimeUtility;
import java.util.Date;
import java.util.Properties;

public class MailSmoke {
    static void send(int port, String pass) throws Exception { send(port, pass, false); }

    static void send(int port, String pass, boolean oauth) throws Exception {
        Properties props = new Properties();
        props.put("mail.smtp.auth.ntlm.disable", "true");
        props.put("mail.smtp.auth.digest-md5.disable", "true");
        if (oauth) {
            props.put("mail.smtp.auth.mechanisms", "XOAUTH2");
            props.put("mail.smtp.auth.login.disable", "true");
            props.put("mail.smtp.auth.plain.disable", "true");
        }
        props.put("mail.smtp.host", "127.0.0.1");
        props.put("mail.smtp.port", String.valueOf(port));
        props.put("mail.smtp.auth", "true");
        props.put("mail.smtp.connectiontimeout", "20000");
        props.put("mail.smtp.timeout", "60000");
        Session session = Session.getInstance(props, new Authenticator() {
            @Override protected PasswordAuthentication getPasswordAuthentication() {
                return new PasswordAuthentication("engineer@test.ie", pass);
            }
        });
        MimeMessage msg = new MimeMessage(session);
        msg.setFrom(new InternetAddress("jobs@test.ie", "Ó Briain Plumbing", "UTF-8"));
        msg.setRecipients(Message.RecipientType.TO, InternetAddress.parse("customer@test.ie"));
        msg.setRecipients(Message.RecipientType.CC, InternetAddress.parse("office@test.ie"));
        msg.setSubject("Job report GJ-261126-K7QP – Seán’s kitchen", "UTF-8");
        msg.setSentDate(new Date());
        MimeBodyPart text = new MimeBodyPart();
        text.setText("Report attached.\nThanks, Seán", "UTF-8");
        java.io.File pdf = java.io.File.createTempFile("gjtest", ".pdf");
        java.nio.file.Files.write(pdf.toPath(), "%PDF-1.4 test report GJ-261126-K7QP".getBytes("UTF-8"));
        MimeBodyPart file = new MimeBodyPart();
        file.attachFile(pdf, "application/pdf", null);
        file.setFileName(MimeUtility.encodeText("GJ-261126-K7QP.pdf", "UTF-8", null));
        MimeMultipart mp = new MimeMultipart();
        mp.addBodyPart(text);
        mp.addBodyPart(file);
        msg.setContent(mp);
        Transport.send(msg);
    }

    public static void main(String[] args) throws Exception {
        int port = Integer.parseInt(args[0]);
        // The send-only jar really has no NTLM or mail-reading code.
        for (String gone : new String[] {"org.eclipse.angus.mail.auth.Ntlm", "org.eclipse.angus.mail.imap.IMAPStore", "org.eclipse.angus.mail.pop3.POP3Store", "org.eclipse.angus.mail.smtp.DigestMD5"}) {
            try {
                Class.forName(gone);
                throw new IllegalStateException(gone + " is still in the jar");
            } catch (ClassNotFoundException expected) { /* removed, as intended */ }
        }
        send(port, "p@ss w0rd");
        try {
            send(port, "nope");
            throw new IllegalStateException("wrong password was accepted");
        } catch (AuthenticationFailedException expected) {
            System.out.println("Android email library (Angus Mail): OK; wrong password rejected");
        }
        send(port, "test-token-123", true);
        try {
            send(port, "expired", true);
            throw new IllegalStateException("bad token was accepted");
        } catch (AuthenticationFailedException expected) {
            System.out.println("Android email library (Angus Mail): Microsoft token sign-in (XOAUTH2) OK");
        }
    }
}
