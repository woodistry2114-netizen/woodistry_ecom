
import { Router } from 'express';
import Subscriber from '../models/Subscriber.js';
import { asyncHandler } from '../middleware/index.js';
import { sendEmail } from '../services/integrations.js';

const router = Router();

// ============================================================
// EMAIL VALIDATION
// ============================================================

const isValidEmail = (email) => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

// ============================================================
// SEND WELCOME EMAIL
// ============================================================

const sendWelcomeEmail = async (email) => {
  await sendEmail({
    to: email,
    subject: 'Welcome to WOODISTRY | Thoughtful Living Starts Here',

    html: `
      <div style="
        margin:0;
        padding:40px 20px;
        background:#f5f2ec;
        font-family:Arial,Helvetica,sans-serif;
        color:#292824;
      ">

        <div style="
          max-width:600px;
          margin:0 auto;
          background:#ffffff;
          border:1px solid #e8e1d7;
          border-radius:16px;
          overflow:hidden;
        ">

          <!-- HEADER -->

          <div style="
            padding:36px 30px;
            text-align:center;
            border-bottom:1px solid #eee8df;
          ">

            <div style="
              font-size:25px;
              letter-spacing:5px;
              color:#292824;
              font-weight:500;
              font-family:Georgia,'Times New Roman',serif;
            ">
              WOODISTRY
            </div>

            <div style="
              margin-top:10px;
              font-size:10px;
              letter-spacing:3px;
              color:#8a8175;
            ">
              THOUGHTFUL LIVING
            </div>

          </div>

          <!-- CONTENT -->

          <div style="
            padding:45px 35px;
            text-align:center;
          ">

            <div style="
              font-size:11px;
              letter-spacing:3px;
              text-transform:uppercase;
              color:#9a7957;
              font-weight:600;
            ">
              A LITTLE NOTE FROM US
            </div>

            <h1 style="
              margin:18px 0 16px;
              font-family:Georgia,'Times New Roman',serif;
              font-size:36px;
              line-height:1.2;
              font-weight:400;
              color:#292824;
            ">
              Welcome to WOODISTRY.
            </h1>

            <p style="
              margin:0 auto;
              max-width:470px;
              font-size:15px;
              line-height:1.9;
              color:#706d67;
            ">
              We're delighted to have you here.

              Discover thoughtfully designed furniture,
              timeless materials and beautiful ideas
              that make a house feel more like home.

              We'll share inspiration, new collections
              and stories crafted with care, never too often.
            </p>

            <div style="
              margin:32px auto;
              width:65px;
              height:1px;
              background:#d8d0c5;
            "></div>

            <p style="
              margin:0;
              font-size:15px;
              line-height:1.8;
              color:#55514b;
            ">
              Here's to creating spaces you'll love
              coming home to.
            </p>

            <p style="
              margin:30px 0 0;
              font-family:Georgia,'Times New Roman',serif;
              font-size:20px;
              color:#292824;
            ">
              With warmth,<br/>
              <strong style="font-weight:400;">
                Team WOODISTRY
              </strong>
            </p>

          </div>

          <!-- FOOTER -->

          <div style="
            padding:22px 30px;
            text-align:center;
            background:#f8f6f2;
            border-top:1px solid #eee8df;
            font-size:12px;
            line-height:1.7;
            color:#8a857d;
          ">
            You're receiving this email because you subscribed
            to WOODISTRY updates.
            <br/>
            Thoughtfully designed for the way you live.
          </div>

        </div>

      </div>
    `
  });
};

// ============================================================
// SUBSCRIBE
// ============================================================

router.post(
  '/subscribe',

  asyncHandler(async (req, res) => {

    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();

    // VALIDATE EMAIL

    if (!email) {
      return res.status(400).json({
        success: false,
        code: 'EMAIL_REQUIRED',
        message: 'Please enter your email address.'
      });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_EMAIL',
        message: 'Please enter a valid email address.'
      });
    }

    // CHECK EXISTING SUBSCRIBER

    const existingSubscriber = await Subscriber.findOne({ email });

    if (existingSubscriber) {

      if (existingSubscriber.isSubscribed) {
        return res.status(409).json({
          success: false,
          code: 'ALREADY_SUBSCRIBED',
          message: "You're already subscribed to WOODISTRY updates."
        });
      }

      // RE-SUBSCRIBE

      existingSubscriber.isSubscribed = true;
      existingSubscriber.subscribedAt = new Date();
      existingSubscriber.unsubscribedAt = null;

      await existingSubscriber.save();

      try {
        await sendWelcomeEmail(email);
      } catch (emailError) {
        console.error(
          '[WOODISTRY Newsletter] Welcome email failed:',
          emailError
        );
      }

      return res.status(200).json({
        success: true,
        code: 'RESUBSCRIBED',
        message: 'Welcome back to WOODISTRY. You are subscribed again.'
      });
    }

    // CREATE NEW SUBSCRIBER

    const subscriber = await Subscriber.create({
      email,
      isSubscribed: true,
      subscribedAt: new Date()
    });

    // SEND WELCOME EMAIL

    try {
      await sendWelcomeEmail(email);

    } catch (emailError) {

      console.error(
        '[WOODISTRY Newsletter] Welcome email failed:',
        emailError
      );

      await Subscriber.deleteOne({
        _id: subscriber._id
      });

      return res.status(500).json({
        success: false,
        code: 'WELCOME_EMAIL_FAILED',
        message: 'We could not complete your subscription right now. Please try again.'
      });
    }

    // SUCCESS

    return res.status(201).json({
      success: true,
      code: 'SUBSCRIBED',
      message: 'Welcome to WOODISTRY! You are now part of our community.'
    });

  })
);

export default router;
