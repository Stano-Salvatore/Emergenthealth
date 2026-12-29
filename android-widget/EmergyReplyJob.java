package app.emergenthealth;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.os.PersistableBundle;

/**
 * Carries an inline reply to the server. Emergy can take longer to answer than
 * a broadcast receiver is allowed to live, so the wait happens in a job.
 */
public class EmergyReplyJob extends JobService {

    private static final int JOB_BASE = 930000;

    static void enqueue(Context ctx, String text) {
        JobScheduler js = ctx.getSystemService(JobScheduler.class);
        int id = JOB_BASE + (int) (System.currentTimeMillis() % 1000);
        PersistableBundle extras = new PersistableBundle();
        extras.putString("text", text);
        ComponentName who = new ComponentName(ctx, EmergyReplyJob.class);
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                JobInfo fast = new JobInfo.Builder(id, who).setExtras(extras)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setExpedited(true).build();
                if (js.schedule(fast) == JobScheduler.RESULT_SUCCESS) return;
            }
            JobInfo plain = new JobInfo.Builder(id, who).setExtras(extras).setOverrideDeadline(0).build();
            if (js.schedule(plain) == JobScheduler.RESULT_SUCCESS) return;
        } catch (Exception ignored) {}
        EmergyChat.replied(ctx, "I couldn't send that. Open the chat to try again.", false);
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        final String text = params.getExtras().getString("text", "");
        final Context ctx = getApplicationContext();
        new Thread(() -> {
            String answer;
            try {
                answer = EmergyChat.send(ctx, text);
                if (answer.isEmpty()) answer = "I went quiet there. Open the chat to see if I answered.";
            } catch (EmergyChat.SignedOut e) {
                answer = "You're signed out. Open the app and sign in to talk to me.";
            } catch (IllegalStateException e) {
                answer = "busy".equals(e.getMessage())
                    ? "That's a lot of questions. Give me a little while and ask again."
                    : "I couldn't reach my brain just now. Open the chat to try again.";
            } catch (Exception e) {
                answer = "I couldn't reach my brain just now. Open the chat to try again.";
            }
            EmergyChat.replied(ctx, answer, false);
            jobFinished(params, false);
        }).start();
        return true;
    }

    /** Never retried: the message may already have been saved. */
    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
